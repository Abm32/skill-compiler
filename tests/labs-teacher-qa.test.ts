import assert from "node:assert/strict";
import {test} from "node:test";
import {paperParcelDraft} from "../src/fixture.ts";
import {graphRevision} from "../src/graph.ts";
import {createProject, editTranslation} from "../src/project.ts";
import {LabError} from "../src/labs/transport.ts";
import {buildTeacherQaMessage, isStaleReview, maxTeacherQaMessageChars, parseTeacherQaReply, teacherQaResult} from "../src/labs/teacher-qa.ts";
import {createTeacherQaAgent, maxTeacherQaReplyChars} from "../src/labs/teacher-qa-agent.ts";

// Synthetic Malayalam fixture and an in-memory stand-in for the agent API. Nothing here reaches Sarvam.
const graph = paperParcelDraft();
const tuck = graph.segments.find(segment=>segment.id==="source-tuck")!;
const fold = graph.segments.find(segment=>segment.id==="source-fold")!;
const first = {segmentId:tuck.id, quote:"അതിനടിയിൽ തിരുകുക", concern:"Under which flap? The step has no observable cue."};
const second = {segmentId:fold.id, quote:fold.text, concern:"Check the fold order against the learner wording."};

test("teacher QA message is bounded, deterministic and carries only the draft fields the agent needs", () => {
  const input=paperParcelDraft(), before=structuredClone(input);
  const message=buildTeacherQaMessage(input);
  assert.equal(message,buildTeacherQaMessage(paperParcelDraft()));
  assert.deepEqual(input,before);
  assert.ok(message.length<=maxTeacherQaMessageChars);
  const [instructions,json]=message.split("\nDRAFT\n");
  assert.match(instructions!,/JSON only/);
  assert.match(instructions!,/at most three objects \{"segmentId":"\.\.\.","quote":"\.\.\.","concern":"\.\.\."\}/);
  assert.match(instructions!,/verbatim.*original language; never quote a translation/);
  assert.match(instructions!,/Do not edit, approve or reject/);
  const draft=JSON.parse(json!) as {nodes:Record<string,string>[];segments:unknown};
  assert.deepEqual(Object.keys(draft),["title","sourceLanguage","targetLanguage","nodes","segments"]);
  assert.deepEqual(draft.segments,input.segments);
  assert.deepEqual(draft.nodes[2],{id:"tuck",kind:"action",translation:"Fold the top point down and tuck it underneath.",cue:"",segmentId:"source-tuck"});
});

test("teacher QA refuses an over-size or sourceless draft before anything is sent", () => {
  const large=paperParcelDraft();
  for(const segment of large.segments)segment.text="ക".repeat(8_000);
  assert.throws(()=>buildTeacherQaMessage(large),/too large for one review/);
  assert.throws(()=>buildTeacherQaMessage({...paperParcelDraft(),segments:[]}),/original words/);
  const secret=paperParcelDraft();secret.nodes[0]!.translation="api_key=secret_value_for_test_only";
  assert.throws(()=>buildTeacherQaMessage(secret),(e:Error)=>!e.message.includes("secret_value_for_test_only"));
});

test("teacher QA keeps a valid reply, whether bare, in prose, in a code fence or in a wrapper object", () => {
  const list=JSON.stringify([first,second]);
  const expected={candidates:[first,second],rejected:{}};
  assert.deepEqual(parseTeacherQaReply(list,graph),expected);
  assert.deepEqual(parseTeacherQaReply("Here is what I would check:\n"+list+"\nThe teacher decides.",graph),expected);
  assert.deepEqual(parseTeacherQaReply("Three things.\n```json\n"+JSON.stringify([first,second],null,2)+"\n```\nNothing was changed.",graph),expected);
  assert.deepEqual(parseTeacherQaReply(JSON.stringify({issues:[first,second]}),graph),expected);
  // Fields the contract does not name never reach the teacher.
  assert.deepEqual(parseTeacherQaReply(JSON.stringify([{...first,approved:true,fix:"rewrite it"}]),graph),{candidates:[first],rejected:{}});
  assert.deepEqual(parseTeacherQaReply("[]",graph),{candidates:[],rejected:{}});
});

test("teacher QA rejects a quote from the translation, an unknown segment and an unusable concern", () => {
  const translated=graph.nodes.find(node=>node.id==="tuck")!.translation;
  assert.deepEqual(parseTeacherQaReply(JSON.stringify([{...first,quote:translated}]),graph),{candidates:[],rejected:{quote_not_in_segment:1}});
  // A real source quote, but cited against another segment.
  assert.deepEqual(parseTeacherQaReply(JSON.stringify([{...first,segmentId:fold.id}]),graph),{candidates:[],rejected:{quote_not_in_segment:1}});
  assert.deepEqual(parseTeacherQaReply(JSON.stringify([{...first,quote:"  "}]),graph),{candidates:[],rejected:{quote_not_in_segment:1}});
  assert.deepEqual(parseTeacherQaReply(JSON.stringify([{...first,segmentId:"source-missing"},second]),graph),{candidates:[second],rejected:{unknown_segment:1}});
  assert.deepEqual(parseTeacherQaReply(JSON.stringify([{...first,concern:" \n "},{...first,concern:"Use api_key=secret_value_for_test_only"}]),graph),
    {candidates:[],rejected:{invalid_concern:2}});
  const tidy=parseTeacherQaReply(JSON.stringify([{...first,quote:" "+first.quote+"\n",concern:"  Which\n\tflap?  "+"x".repeat(400)}]),graph).candidates[0]!;
  assert.equal(tidy.quote,first.quote);
  assert.equal(tidy.concern.length,300);
  assert.ok(tidy.concern.startsWith("Which flap? x"));
});

test("teacher QA caps the list at three and drops duplicates", () => {
  const five=[1,2,3,4,5].map(n=>({...first,concern:"Concern "+n}));
  const capped=parseTeacherQaReply(JSON.stringify(five),graph);
  assert.deepEqual(capped.candidates,five.slice(0,3));
  assert.deepEqual(capped.rejected,{over_limit:2});
  assert.deepEqual(parseTeacherQaReply(JSON.stringify([first,second,{...first,concern:first.concern.toUpperCase()},first]),graph),
    {candidates:[first,second],rejected:{duplicate:2}});
});

test("teacher QA turns a malformed or empty reply into zero candidates with a reason, never a throw", () => {
  for(const reply of ["[{\"segmentId\":","I found nothing to flag.","{\"segmentId\":\"source-tuck\"}","]["]) {
    assert.deepEqual(parseTeacherQaReply(reply,graph),{candidates:[],rejected:{},reason:"no_json_list"});
  }
  for(const reply of [""," \n\t"])assert.deepEqual(parseTeacherQaReply(reply,graph),{candidates:[],rejected:{},reason:"empty_reply"});
  assert.deepEqual(parseTeacherQaReply(JSON.stringify([42,null,"text",{segmentId:7,quote:first.quote,concern:"x"},{segmentId:tuck.id}]),graph),
    {candidates:[],rejected:{malformed:5}});
});

test("teacher QA result names its draft revision, and goes stale as soon as the draft changes", () => {
  const result=teacherQaResult(graph,JSON.stringify([first]));
  assert.deepEqual(result,{graphRevision:graphRevision(graph),candidates:[first],rejected:{}});
  assert.equal(isStaleReview(result,graph),false);
  assert.equal(isStaleReview(result,paperParcelDraft()),false);
  assert.equal(isStaleReview(result,editTranslation(createProject(),"tuck","Fold the top point down.").draft),true);
});

type Sent = {method:string; path:string; body?:unknown; headers:Headers};
/** Stand-in for the Managed Agents API. `status` answers each poll; `fail` answers one route with an HTTP error. */
function agentApi(script:{status?:(poll:number)=>string; output?:unknown; conversationId?:string; fail?:[RegExp,number]; hang?:AbortController}={}) {
  const sent:Sent[]=[];
  let polls=0;
  const send=(async (url,init) => {
    const target=new URL(String(url));
    assert.equal(target.origin,"https://chat.sarvamclaw.sarvam.ai");
    assert.equal(target.search,"");
    assert.equal(init?.redirect,"error");
    assert.ok(init?.signal instanceof AbortSignal);
    const path=target.pathname;
    sent.push({method:init?.method??"GET",path,body:typeof init?.body==="string"?JSON.parse(init.body) as unknown:undefined,headers:new Headers(init?.headers)});
    if(script.fail?.[0].test(path))return new Response("private provider text",{status:script.fail[1]});
    if(path==="/v1/conversations")return Response.json({id:script.conversationId??"conv-1"});
    if(path==="/v1/responses")return Response.json({responseId:"resp-1"},{status:202});
    if(path.endsWith("/stop"))return Response.json({});
    if(path.endsWith("/status")) {
      if(script.hang) {
        const signal=init!.signal!;
        return new Promise<Response>((_resolve,reject)=>{signal.addEventListener("abort",()=>reject(signal.reason));script.hang!.abort();});
      }
      return Response.json({status:script.status?.(polls++)??"completed"});
    }
    return Response.json({output:script.output??[{role:"assistant",parts:[{type:"text",text:JSON.stringify([first])}]}]});
  }) as typeof fetch;
  let clock=0;
  const agent=createTeacherQaAgent("test-key","agent-test",{send,now:()=>clock,sleep:async ms=>{clock+=ms;}});
  return {agent,sent,routes:()=>sent.map(call=>call.method+" "+call.path),clock:()=>clock};
}
const turnPath="/v1/conversations/conv-1/responses/resp-1";
const stop="POST /v1/conversations/conv-1/stop";

test("teacher QA agent: one conversation, one message, polling, then the joined text parts", async () => {
  const api=agentApi({status:poll=>poll<2?"in_progress":"completed",output:[
    {parts:[{type:"reasoning",text:"hidden"},{type:"text",text:"one"}]},{parts:[{type:"file",url:"https://example.com/x"},{type:"text",text:"two"}]},
  ]});
  assert.equal(await api.agent("the built message"),"one\ntwo");
  assert.deepEqual(api.routes(),["POST /v1/conversations","POST /v1/responses","GET "+turnPath+"/status","GET "+turnPath+"/status","GET "+turnPath+"/status","GET "+turnPath]);
  assert.equal(api.clock(),4_500);
  for(const call of api.sent) {
    assert.equal(call.headers.get("authorization"),"Bearer test-key");
    assert.equal(call.headers.get("x-panja-origin"),"managed_agents");
    assert.equal(call.headers.get("content-type"),"application/json");
  }
  assert.deepEqual(api.sent[0]!.body,{agentId:"agent-test"});
  const turn=api.sent[1]!.body as {message:{id:string}};
  assert.match(turn.message.id,/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  assert.deepEqual(turn,{id:"conv-1",stream:false,message:{id:turn.message.id,role:"user",parts:[{type:"text",text:"the built message"}]}});
});

test("teacher QA agent: a provider HTTP error is reported by status only, and a started turn is stopped", async () => {
  const refused=agentApi({fail:[/^\/v1\/conversations$/,401]});
  await assert.rejects(refused.agent("m"),{name:"Error",message:"Sarvam returned HTTP 401."});
  assert.deepEqual(refused.routes(),["POST /v1/conversations"]);
  const undeployed=agentApi({fail:[/^\/v1\/responses$/,409]});
  await assert.rejects(undeployed.agent("m"),/^Error: Sarvam returned HTTP 409\. Check that the Teacher QA agent is deployed/);
  const broken=agentApi({fail:[/\/status$/,500]});
  await assert.rejects(broken.agent("m"),(error:Error)=>error instanceof LabError&&error.message==="Sarvam returned HTTP 500.");
  assert.equal(broken.routes().at(-1),stop);
});

test("teacher QA agent: only a completed turn is read; a turn waiting for an action is stopped", async () => {
  const failed=agentApi({status:()=>"failed"});
  await assert.rejects(failed.agent("m"),/turn failed/);
  assert.deepEqual(failed.routes().slice(2),["GET "+turnPath+"/status"]);
  const waiting=agentApi({status:()=>"requires_action"});
  await assert.rejects(waiting.agent("m"),/tool result or an approval/);
  assert.equal(waiting.routes().at(-1),stop);
  await assert.rejects(agentApi({status:()=>"stopped"}).agent("m"),/was stopped/);
  await assert.rejects(agentApi({status:()=>"paused"}).agent("m"),/unknown turn status/);
});

test("teacher QA agent: the deadline stops the turn and reports a timeout", async () => {
  const api=agentApi({status:()=>"in_progress"});
  await assert.rejects(api.agent("m"),/did not answer within 90 seconds/);
  assert.equal(api.clock(),90_000);
  assert.equal(api.routes().filter(route=>route.endsWith("/status")).length,59);
  assert.equal(api.routes().at(-1),stop);
  assert.ok(!api.routes().includes("GET "+turnPath));
});

test("teacher QA agent: a caller abort cancels the pending request and stops the turn", async () => {
  const controller=new AbortController();
  const api=agentApi({hang:controller});
  await assert.rejects(api.agent("m",controller.signal),/cancelled/);
  assert.equal(api.routes().at(-1),stop);
  // Already aborted: nothing is sent at all.
  const idle=agentApi();
  await assert.rejects(idle.agent("m",controller.signal),/cancelled/);
  assert.deepEqual(idle.routes(),[]);
});

test("teacher QA agent: bounded reply, one review at a time, and no unchecked identifier in a URL", async () => {
  const long=agentApi({output:[{parts:[{type:"text",text:"x".repeat(maxTeacherQaReplyChars+1)}]}]});
  await assert.rejects(long.agent("m"),/longer than the review limit/);
  const odd=agentApi({conversationId:"../agents"});
  await assert.rejects(odd.agent("m"),/failed or returned invalid data/);
  assert.deepEqual(odd.routes(),["POST /v1/conversations"]);
  const busy=agentApi({status:poll=>poll<1?"in_progress":"completed"});
  const running=busy.agent("m");
  await assert.rejects(busy.agent("m"),/already running/);
  assert.equal(await running,JSON.stringify([first]));
  assert.equal(await busy.agent("m"),JSON.stringify([first]));
  assert.throws(()=>createTeacherQaAgent(" ","agent-test"),/SARVAM_API_KEY/);
  assert.throws(()=>createTeacherQaAgent("test-key","agent id\nwith spaces"),(e:Error)=>/SARVAM_TEACHER_QA_AGENT_ID/.test(e.message)&&!e.message.includes("with spaces"));
});
