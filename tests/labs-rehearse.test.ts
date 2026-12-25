import assert from "node:assert/strict";
import { test } from "node:test";
import { paperParcelDraft } from "../src/fixture.ts";
import { rehearse, type RehearseInput } from "../src/labs/rehearse.ts";
import type { LabRequest } from "../src/labs/contracts.ts";

const input = (): RehearseInput => ({graph: paperParcelDraft(), nodeId:"tuck"});
const node = input().graph.nodes.find(step=>step.id==="tuck")!;
const question = {nodeId:node.id, evidenceId:node.anchor.segmentId, exactQuote:node.anchor.quote, question:"Which flap should I tuck the top point under?"};
const envelope = (questions:unknown) => ({
  model:"glm5.3-flash",
  choices:[{finish_reason:"stop",message:{content:JSON.stringify({questions}), reasoning_content:"hidden provider field"}}],
  usage:{prompt_tokens:68,completion_tokens:94},
});

test("rehearsal: independent Token Factory request; grounded output never edits the draft", async () => {
  const data = input();
  const original = structuredClone(data);
  let sent:LabRequest | undefined;
  const result = await rehearse(async req=>{sent=req;return envelope([question]);}, data);
  assert.deepEqual(data,original);
  assert.deepEqual(result,{model:"glm5.3-flash",questions:[question],usage:{inputTokens:68,outputTokens:94}});
  assert.equal(sent!.path,"/v2/chat/completions");
  assert.equal(sent!.method,"POST");
  assert.ok(sent!.maxResponseBytes!<=64_000);
  const body = sent!.body as {model:string;reasoning_effort:string;max_tokens:number; response_format:{type:string;json_schema:{strict:boolean;schema:{additionalProperties:boolean}}};messages:{role:string;content:string}[]};
  assert.equal(body.model,"glm5.3-flash");
  assert.equal(body.reasoning_effort,"low");
  assert.equal(body.max_tokens,800);
  assert.equal(body.response_format.type,"json_schema");
  assert.equal(body.response_format.json_schema.strict,true);
  assert.equal(body.response_format.json_schema.schema.additionalProperties,false);
  assert.deepEqual(body.messages.map(x=>x.role),["system","user"]);
  const payload = JSON.parse(body.messages[1]!.content);
  assert.ok(JSON.stringify(payload).includes(node.anchor.quote));
  assert.ok(!JSON.stringify(payload).includes(data.graph.segments.at(-1)!.text));
  assert.ok(!JSON.stringify(result).includes("hidden provider field"));
});

test("rehearsal: a genuine no-questions result does not imply approval", async () => {
  const raw = envelope([]); const data = input();
  assert.deepEqual((await rehearse(async()=>raw,data)).questions,[]);
  assert.equal(data.graph.nodes.find(n=>n.id==="tuck")!.cue,"");
});

test("rehearsal: rejects fabricated or cross-step evidence and unsupported output", async () => {
  const different = input().graph.nodes[0]!;
  const cases:unknown[] = [
    [{...question,exactQuote:"invented source quote"}],
    [{...question,evidenceId:different.anchor.segmentId,exactQuote:different.anchor.quote}],
    [{...question,nodeId:"other"}], [{...question,evidenceId:"unknown"}], [{...question,exactQuote:" "}],
    [{...question,question:""}], [{...question,question:"x".repeat(601)}],
    [question,question,question], [{...question, approve:true}], {},
  ];
  for (const bad of cases) await assert.rejects(rehearse(async()=>envelope(bad),input()));
});

test("rehearsal: source binding cannot be bypassed by a different line in the same segment", async () => {
  const data = input(); data.graph.segments.find(s=>s.id===node.anchor.segmentId)!.text += " An unrelated sentence.";
  await assert.rejects(rehearse(async()=>envelope([{...question,exactQuote:"An unrelated sentence."}]),data));
});

test("rehearsal: malformed, truncated, wrong-model and refusal responses do not become advice", async () => {
  const good = envelope([question]); const cases=[
    {...good,model:"sarvam-105b"}, {...good,choices:[]},
    {...good,choices:[{finish_reason:"length",message:{content:JSON.stringify({questions:[question]})}}]},
    {...good,choices:[{finish_reason:"stop",message:{content:"not-json"}}]},
    {...good,choices:[{finish_reason:"stop",message:{content:"",reasoning_content:"secret scratchpad"}}]},
    {...good,choices:[{finish_reason:"stop",message:{content:"{}",refusal:"refused"}}]},
    {...good,usage:{prompt_tokens:-1,completion_tokens:3}},
  ];
  for(const raw of cases) await assert.rejects(rehearse(async()=>raw,input()));
  await assert.rejects(rehearse(async()=>{throw new Error("do-not-echo provider credential");},input()),
    (e:Error)=>!e.message.includes("do-not-echo"));
});

test("rehearsal: malformed input, nonunique structural identifiers or oversize context never call provider", async () => {
  let calls=0;
  const send=async()=>{calls++;return envelope([]);};
  const bad=input();bad.graph.nodes.push({...bad.graph.nodes[0]!});
  const badSource=input();badSource.graph.nodes[2]!.anchor.quote="NOT IN SOURCE";
  const tooMany=input();tooMany.graph.edges=Array.from({length:513},()=>({...tooMany.graph.edges[0]!}));
  const badParams=[{...input(),nodeId:"unknown"},bad,badSource,tooMany,{...input(),extra:"private"} as RehearseInput];
  for(const data of badParams)await assert.rejects(rehearse(send,data));
  assert.equal(calls,0);
});

test("rehearsal: credentials and surplus context are blocked before transfer; spurious model secrets never surface",async()=>{
  const data=input();data.graph.nodes[2]!.translation="api-subscription-key: secret_value_for_test_only";
  const large=input();const n=large.graph.nodes[2]!;
  const segment=large.graph.segments.find(s=>s.id===n.anchor.segmentId)!;
  n.instruction="a".repeat(1_900);n.translation="b".repeat(1_900);n.cue="c".repeat(1_900);
  n.anchor.quote=n.instruction;n.cueAnchor={segmentId:segment.id,quote:n.cue};
  segment.text=n.instruction+" "+n.cue;
  let calls=0;const send=async()=>{calls++;return envelope([]);};
  for(const candidate of [data,large]) await assert.rejects(rehearse(send,candidate));
  assert.equal(calls,0);
  await assert.rejects(rehearse(async()=>envelope([{...question,question:"Is the Bearer secret-token-example the right value?"}]),input()),
    (e:Error)=>!e.message.includes("secret-token-example"));
  await assert.rejects(rehearse(async()=>envelope([question,question]),input()));
});

test("rehearsal: may cite a node's distinct observable-cue segment, retaining exact original Unicode",async()=>{
  const data=input();const selected=data.graph.nodes.find(n=>n.id===data.nodeId)!;
  const cue="അരികു നോക്കുക.";
  data.graph.segments.push({id:"clarification",text:cue});
  selected.cue="Look for the edge.";selected.cueAnchor={segmentId:"clarification",quote:cue};
  const expected={nodeId:selected.id,evidenceId:"clarification",exactQuote:cue,question:"Which edge should I look for?"};
  const result=await rehearse(async()=>envelope([expected]),data);
  assert.deepEqual(result.questions,[expected]);
});
