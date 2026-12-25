import assert from "node:assert/strict";
import {test} from "node:test";
import {createServer, type RequestListener} from "node:http";
import {once} from "node:events";
import {mkdtemp, writeFile, rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {createHostedOperator, refuseVoiceCheckin} from "../src/hosted-operator.ts";
import {createLocalOperator} from "../src/local-operator.ts";
import {createProject, editCue, exampleCorrection, maxReportChars, publish, reportStuck, reviewDraft} from "../src/project.ts";
import {learnerWordsFromTranscript, voiceCheckinBaseUrl, voiceCheckinConsent, voiceCheckinConsentHeader, voiceCheckinMaxSessionMs} from "../src/labs/voice-checkin.ts";
import {createVoiceCheckin, voiceCheckinConfig, voiceCheckinCooldownMs, voiceCheckinMaxPerRun, VoiceCheckinError, type VoiceCheckin} from "../src/labs/voice-checkin-address.ts";

// Synthetic identifiers and an in-memory stand-in for the Voice Agents API. Nothing here reaches Sarvam.
const config = {key:"voice-test-key", orgId:"org-1", workspaceId:"ws-1", appId:"app-1", version:"3"};
const upstream = "https://apps.sarvam.ai/api/app-runtime/orgs/org-1/workspaces/ws-1/apps/app-1/url?interaction_type=call&version=3";
const address = {url:"wss://voice.sarvam.ai/session/abc?signature=s1", reference_id:"ref-1"};

/** An issuer on a fake clock. `answer` builds each upstream reply. */
function issuer(answer:()=>Response=()=>Response.json({...address,expires_in:60,internal:"hidden provider field"})) {
  const sent:{url:string; init?:RequestInit}[]=[];
  let clock=0;
  const issue=createVoiceCheckin(config,{now:()=>clock,send:(async (url,init) => { sent.push({url:String(url),init}); return answer(); }) as typeof fetch});
  return {issue,sent,wait:(ms:number)=>{clock+=ms;}};
}
const refused=(issue:VoiceCheckin)=>issue().then(()=>{throw new Error("expected a refusal");},(error:unknown)=>{assert.ok(error instanceof VoiceCheckinError);return error;});

test("voice check-in: one fixed upstream request from server configuration, and only url and reference_id come back", async () => {
  const {issue,sent}=issuer();
  assert.deepEqual(await issue(),address);
  assert.equal(sent.length,1);
  assert.equal(sent[0]!.url,upstream);
  const init=sent[0]!.init!;
  assert.equal(init.method,"GET");
  assert.equal(init.redirect,"error");
  assert.equal(init.credentials,"omit");
  assert.equal(new Headers(init.headers).get("x-api-key"),"voice-test-key");
  assert.equal(init.body,undefined);
});

test("voice check-in: an address that is not wss on a sarvam.ai host is refused and not counted", async () => {
  const bad=[
    {...address,url:"https://voice.sarvam.ai/session"}, {...address,url:"ws://voice.sarvam.ai/session"},
    {...address,url:"wss://voice.example.com/session"}, {...address,url:"wss://sarvam.ai.example.com/session"},
    {...address,url:"wss://evilsarvam.ai/session"}, {...address,url:"wss://user:secret@voice.sarvam.ai/session"},
    {...address,url:"not a url"}, {url:address.url}, {...address,reference_id:""}, {...address,reference_id:7}, [address], null,
  ];
  for(const body of bad) {
    const error=await refused(issuer(()=>Response.json(body)).issue);
    assert.equal(error.status,502);
    assert.equal(error.message,"Sarvam did not return a usable voice session address.");
  }
  assert.equal((await refused(issuer(()=>new Response("<html>")).issue)).status,502);
  assert.equal((await refused(issuer(()=>Response.json({...address,padding:"x".repeat(20_000)})).issue)).status,502);
  // Five failures in a row do not use up the run's five addresses.
  let fail=true;
  const flaky=issuer(()=>fail?Response.json({url:"https://voice.sarvam.ai"}):Response.json(address));
  for(let n=0;n<voiceCheckinMaxPerRun;n++){await refused(flaky.issue);flaky.wait(voiceCheckinCooldownMs);}
  fail=false;
  assert.deepEqual(await flaky.issue(),address);
});

test("voice check-in: upstream 401, 404, 429 and 500 become clear errors, with a valid retry hint passed on", async () => {
  const answer=(status:number,headers:Record<string,string>={})=>issuer(()=>new Response("private provider text org-1",{status,headers})).issue;
  const key=await refused(answer(401));
  assert.equal(key.status,502);
  assert.match(key.message,/refused the Voice Agents key \(HTTP 401\)\. Check SARVAM_VOICE_API_KEY/);
  assert.match((await refused(answer(403))).message,/HTTP 403/);
  assert.match((await refused(answer(404))).message,/could not find the configured voice agent or version/);
  const limited=await refused(answer(429,{"x-retry-after":"7"}));
  assert.deepEqual([limited.status,limited.retryAfter],[429,7]);
  assert.match(limited.message,/limiting voice sessions/);
  assert.equal((await refused(answer(429,{"retry-after":"30"}))).retryAfter,30);
  for(const hint of ["soon","-1","0","1.5","99999"])assert.equal((await refused(answer(429,{"x-retry-after":hint}))).retryAfter,undefined);
  const broken=await refused(answer(500));
  assert.deepEqual([broken.status,broken.message],[502,"Sarvam returned HTTP 500 for the voice check-in."]);
  const offline=createVoiceCheckin(config,{send:(async()=>{throw new TypeError("fetch failed: voice-test-key");}) as typeof fetch});
  assert.deepEqual([(await refused(offline)).status,(await refused(offline)).status],[502,429]);
  for(const error of [key,limited,broken,await refused(answer(404))])assert.doesNotMatch(error.message,/private provider text|org-1|ws-1|app-1|voice-test-key/);
});

test("voice check-in: a cooldown between requests and a hard cap for one operator run", async () => {
  const {issue,sent,wait}=issuer();
  assert.deepEqual(await issue(),address);
  const early=await refused(issue);
  assert.deepEqual([early.status,early.retryAfter],[429,20]);
  wait(voiceCheckinCooldownMs-500);
  assert.equal((await refused(issue)).retryAfter,1);
  // Two requests started together: the second is refused, so only one address is out at a time.
  wait(500);
  const [one,two]=await Promise.allSettled([issue(),issue()]);
  assert.equal(one.status,"fulfilled");
  assert.equal(two.status,"rejected");
  assert.equal(sent.length,2);
  for(let n=2;n<voiceCheckinMaxPerRun;n++){wait(voiceCheckinCooldownMs);await issue();}
  assert.equal(sent.length,voiceCheckinMaxPerRun);
  wait(10*voiceCheckinCooldownMs);
  const spent=await refused(issue);
  assert.deepEqual([spent.status,spent.retryAfter],[429,undefined]);
  assert.match(spent.message,/all 5 of its voice check-ins\. Restart the local operator/);
  assert.equal(sent.length,voiceCheckinMaxPerRun);
});

test("voice check-in: needs all five variables, and a malformed one is named without its value", () => {
  const env={SARVAM_VOICE_API_KEY:" voice-test-key ",SARVAM_VOICE_ORG_ID:"org-1",SARVAM_VOICE_WORKSPACE_ID:"ws-1",SARVAM_VOICE_APP_ID:"app-1",SARVAM_VOICE_AGENT_VERSION:"3"};
  assert.deepEqual(voiceCheckinConfig(env),config);
  for(const name of Object.keys(env))assert.equal(voiceCheckinConfig({...env,[name]:undefined}),undefined);
  assert.equal(voiceCheckinConfig({...env,SARVAM_VOICE_APP_ID:"  "}),undefined);
  assert.equal(voiceCheckinConfig({SARVAM_API_KEY:"the-main-key"}),undefined);
  const invalid:[Partial<typeof config>,RegExp][]=[
    [{key:"two words"},/^SARVAM_VOICE_API_KEY is not a usable key\.$/], [{orgId:"../admin"},/^SARVAM_VOICE_ORG_ID is not a usable ID\.$/],
    [{workspaceId:".."},/^SARVAM_VOICE_WORKSPACE_ID is not a usable ID\.$/], [{appId:"app?x=1"},/^SARVAM_VOICE_APP_ID is not a usable ID\.$/],
    [{version:"0"},/^SARVAM_VOICE_AGENT_VERSION must be a positive whole number\.$/], [{version:"2&interaction_type=text"},/^SARVAM_VOICE_AGENT_VERSION/],
  ];
  for(const [change,message] of invalid)assert.throws(()=>createVoiceCheckin({...config,...change}),{message});
});

type Local = {origin:string; cookie:string; get:(path:string,headers?:Record<string,string>)=>Promise<Response>};
async function withLocal(voice:VoiceCheckin|undefined, run:(local:Local)=>Promise<void>) {
  const dir=await mkdtemp(join(tmpdir(),"skill-voice-test-"));
  await writeFile(join(dir,"index.html"),"<h1>studio</h1>");
  let handler:RequestListener=(_req,res)=>{res.end();};
  const server=createServer((req,res)=>handler(req,res));
  server.listen(0,"127.0.0.1");await once(server,"listening");
  const port=server.address();assert.ok(port&&typeof port!=="string");
  const origin="http://127.0.0.1:"+port.port;
  handler=createLocalOperator({origin,staticDir:dir,voice});
  try {
    const cookie=(await fetch(origin+"/")).headers.get("set-cookie")!.split(";")[0]!;
    await run({origin,cookie,get:(path,headers={})=>fetch(origin+path,{headers:{cookie,[voiceCheckinConsentHeader]:voiceCheckinConsent,...headers}})});
  } finally {
    await new Promise<void>(resolve=>{server.close(()=>resolve());server.closeAllConnections();});
    await rm(dir,{recursive:true,force:true});
  }
}
// What the SDK requests when its baseUrl is voiceCheckinBaseUrl and its ids are placeholders.
const sdkPath=voiceCheckinBaseUrl+"orgs/local/workspaces/local/apps/local/url?interaction_type=call&version=1";

test("local operator issues a voice address to a consented same-origin session and ignores everything the caller sends", async () => {
  const {issue,sent}=issuer();
  await withLocal(issue,async({get,cookie,origin}) => {
    const status=(path:string)=>fetch(origin+path,{headers:{cookie}}).then(response=>response.json()) as Promise<{voiceCheckin:string}>;
    assert.equal((await status("/api/operator/status")).voiceCheckin,"available");
    assert.equal((await status("/api/operator/lab-status")).voiceCheckin,"available");
    const response=await get(voiceCheckinBaseUrl+"orgs/other-org/workspaces/other-ws/apps/other-app/url?interaction_type=text&version=999&user_identifier=someone",
      {"x-api-key":"caller-key",authorization:"Bearer caller-key"});
    assert.equal(response.status,200);
    assert.equal(response.headers.get("cache-control"),"no-store");
    assert.deepEqual(await response.json(),address);
    assert.equal(sent.length,1);
    assert.equal(sent[0]!.url,upstream);
    assert.deepEqual([...new Headers(sent[0]!.init!.headers).keys()].sort(),["accept","x-api-key"]);
    assert.equal(new Headers(sent[0]!.init!.headers).get("x-api-key"),"voice-test-key");
    // The cooldown reaches the SDK as 429 with the header it reads.
    const again=await get(sdkPath);
    assert.equal(again.status,429);
    assert.equal(again.headers.get("x-retry-after"),"20");
    assert.match((await again.json() as {error:string}).error,/Wait before starting another/);
    assert.equal(sent.length,1);
  });
});

test("local operator refuses a voice address without consent, session cookie or same origin, and on any other path or method", async () => {
  const {issue,sent}=issuer();
  await withLocal(issue,async({get,origin,cookie}) => {
    assert.equal((await get(sdkPath,{[voiceCheckinConsentHeader]:""})).status,400);
    assert.equal((await get(sdkPath,{[voiceCheckinConsentHeader]:"true"})).status,400);
    assert.equal((await fetch(origin+sdkPath,{headers:{cookie}})).status,400);
    assert.equal((await get(sdkPath,{cookie:""})).status,403);
    assert.equal((await get(sdkPath,{cookie:"skill_local_session=guess"})).status,403);
    assert.equal((await get(sdkPath,{origin:"https://untrusted.example"})).status,403);
    assert.equal((await get(sdkPath,{"sec-fetch-site":"cross-site"})).status,403);
    assert.equal((await get(sdkPath,{"sec-fetch-site":"none"})).status,403);
    assert.equal((await get(voiceCheckinBaseUrl+"orgs/a/workspaces/b/apps/c/token")).status,404);
    assert.equal((await get(voiceCheckinBaseUrl+"orgs/a/workspaces/b/apps/c/url/extra")).status,404);
    assert.equal((await get("/api/operator/voice")).status,404);
    const post=await fetch(origin+sdkPath,{method:"POST",headers:{cookie,origin,[voiceCheckinConsentHeader]:voiceCheckinConsent,"content-type":"application/json"},body:"{}"});
    assert.equal(post.status,404);
    assert.equal(sent.length,0);
    assert.equal((await get(sdkPath,{origin,"sec-fetch-site":"same-origin"})).status,200);
  });
});

test("local operator reports a voice check-in as not configured, and passes an upstream limit on with its retry hint", async () => {
  await withLocal(undefined,async({get,cookie,origin}) => {
    for(const path of ["/api/operator/status","/api/operator/lab-status"]) {
      assert.equal((await (await fetch(origin+path,{headers:{cookie}})).json() as {voiceCheckin:string}).voiceCheckin,"not_configured");
    }
    const response=await get(sdkPath);
    assert.equal(response.status,503);
    assert.match((await response.json() as {error:string}).error,/SARVAM_VOICE_\* variables/);
  });
  await withLocal(issuer(()=>new Response("private provider text",{status:429,headers:{"x-retry-after":"7"}})).issue,async({get}) => {
    const response=await get(sdkPath);
    assert.equal(response.status,429);
    assert.equal(response.headers.get("x-retry-after"),"7");
    assert.deepEqual(await response.json(),{error:"Sarvam is limiting voice sessions for now. Try again later."});
  });
  await withLocal(issuer(()=>new Response("private provider text",{status:401})).issue,async({get}) => {
    const response=await get(sdkPath);
    assert.equal(response.status,502);
    assert.equal(response.headers.get("x-retry-after"),null);
    assert.match((await response.json() as {error:string}).error,/SARVAM_VOICE_API_KEY/);
  });
});

test("local studio pages may reach a voice session only when a check-in is configured", async () => {
  const policy=async(local:Local)=>(await fetch(local.origin+"/")).headers.get("content-security-policy")!;
  await withLocal(undefined,async local => {
    assert.match(await policy(local),/script-src 'self' 'unsafe-inline'; .*connect-src 'self'; /);
    assert.doesNotMatch(await policy(local),/sarvam/);
  });
  await withLocal(issuer().issue,async local => {
    assert.match(await policy(local),/script-src 'self' 'unsafe-inline' blob:; .*connect-src 'self' wss:\/\/\*\.sarvam\.ai; frame-ancestors 'none'/);
  });
});

test("hosted operator has no voice proxy: it refuses, and lists the check-in as refused", async () => {
  let touched=0;
  const handle=createHostedOperator({
    caps:{total:400,daily:100,visitor:25},
    store:async commands=>{touched++;return commands.map(()=>0);},
    provider:()=>{touched++;throw new Error("no provider call");}, labs:()=>{touched++;throw new Error("no lab call");},
  });
  const site="https://studio.example";
  for(const method of ["GET","POST"]) {
    const response=await handle(new Request(site+"/api/operator/voice",{method,headers:{cookie:"any",[voiceCheckinConsentHeader]:voiceCheckinConsent}}),"voice");
    assert.equal(response.status,422);
    assert.match((await response.json() as {error:string}).error,/no known price.*only on the private local operator/);
  }
  assert.equal(touched,0);
  assert.equal(refuseVoiceCheckin().status,422);
  for(const operation of ["status","lab-status"]) {
    const status=await handle(new Request(site+"/api/operator/"+operation),operation);
    assert.equal((await status.json() as {voiceCheckin:string}).voiceCheckin,"refused");
  }
});

test("voice transcript helper keeps only the learner's words, collapsed and capped to a saveable stuck report", () => {
  assert.equal(voiceCheckinMaxSessionMs,90_000);
  assert.equal(learnerWordsFromTranscript([
    {role:"bot",content:"Which part of the tuck step is unclear?"},
    {role:"user",content:"  I can't tell\nwhich flap "},
    {role:"bot",content:"Do you mean the lower flap? Tuck it under the left edge."},
    {role:"user",content:"\tthe top point goes under."},
    {role:"assistant",content:"ignored role"}, {role:"user",content:42}, {role:"user",content:""},
  ]),"I can't tell which flap the top point goes under.");
  // The order a real session produced: the agent answered a half-finished sentence, then Sarvam sent the whole of it.
  assert.equal(learnerWordsFromTranscript([
    {role:"user",content:"I am stuck on the 2nd step."},
    {role:"bot",content:"Are you having trouble with the fold, the tuck, or the check?"},
    {role:"user",content:"I am stuck on the 2nd step. I cannot tell which flap goes under the other one."},
    {role:"bot",content:"So you are not sure which flap goes under."},
  ]),"I am stuck on the 2nd step. I cannot tell which flap goes under the other one.");
  for(const silent of [[],[{role:"bot",content:"Hello?"}],[{role:"user",content:" \n\t "}]])assert.equal(learnerWordsFromTranscript(silent),"");
  const long=learnerWordsFromTranscript([{role:"user",content:"മടക്ക് ".repeat(200)},{role:"bot",content:"x"}]);
  assert.ok(long.length<=maxReportChars&&long.length>maxReportChars-10);
  assert.equal(long,long.trim());
  // A character outside the basic plane is never cut in half at the limit.
  const emoji=learnerWordsFromTranscript([{role:"user",content:"a".repeat(maxReportChars-1)+"📦 more"}]);
  assert.equal(emoji,"a".repeat(maxReportChars-1));
  let project=createProject();
  project=editCue(project,exampleCorrection.nodeId,exampleCorrection.sourceCue,exampleCorrection.learnerCue);
  project=publish(reviewDraft(reviewDraft(project,"source"),"translation"));
  assert.equal(reportStuck(project,1,"tuck",long).reports[0]!.message,long);
});
