import assert from "node:assert/strict";
import { test } from "node:test";
import type { LabJson, LabRequest } from "../src/labs/contracts.ts";
import { CUE_CARD_MAX_BYTES, extractCueCard, type CueCardInput } from "../src/labs/document.ts";

// Small actual PNG and JPEG image headers, with the PNG containing a one-pixel
// white/transparent fixture. No private data, no remote requests.
const png = new Uint8Array(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACklEQVR4nGNgAAAAAgABSK+kcQAAAABJRU5ErkJggg==","base64"));
const jpeg = new Uint8Array([255,216,255,192,0,11,8,0,1,0,1,1,1,17,0,255,217]);
const jobId = "019ff577-91b7-7dde-b128-c5f418d06881";
const create = (status = "pending") => ({job_id: jobId, status, run_id: "synthetic-run"});
const input: CueCardInput = { consent:true, image: png, language:"ml-IN" };
const annotation = (kind = "bbox_norm", confidence = 0.95, page = 1) => ({
  confidence,
  sources: [{page_num:page, document_id:"card-fixture", filename:"private-photo.jpg", [kind]:[0.1,0.2,0.6,0.5]}],
});
const result = (status = "completed") => ({
  job_id:jobId, type:"extract", status, version:1,
  usage:{pages_total:1,pages_processed:1,pages_succeeded:1,pages_failed:0},
  result:{materials:["കടലാസ്"],steps:["മടക്കുക", "അറ്റം ഒതുക്കുക"],stop_condition:"അയഞ്ഞാൽ നിർത്തുക"},
  annotations:{materials:[annotation()],steps:[annotation("region_norm"),annotation()],stop_condition:annotation()},
  source_map:{"card-fixture:1": {document_id:"card-fixture",filename:"private-photo.jpg"}},
});
const immediate = {sleep: async (_ms: number) => {}};
const scripted = (...responses: unknown[]) => {
  const calls: LabRequest[] = [];
  const request: LabJson = async (req) => {
    calls.push(req);
    assert.ok(responses.length, "more requests than allowed by the mock");
    const value = responses.shift();
    if (value instanceof Error) throw value;
    return value;
  };
  return {calls, request};
};

test("one multipart Extract submission, bounded status calls, per-item reported page/box provenance and review-only result", async () => {
  const api=scripted(create(),create("running"),create("completed"),result());
  const delays:number[]=[];
  const parsed=await extractCueCard(api.request,input,{sleep:async(ms)=>{delays.push(ms);}});
  assert.deepEqual(api.calls.map(r=>[r.method,r.path]),[
    ["POST","/doc-ai/v1/job/extract"],["GET",`/doc-ai/v1/job/${jobId}/status`],
    ["GET",`/doc-ai/v1/job/${jobId}/status`],["GET",`/doc-ai/v1/job/${jobId}/results`],
  ]);
  assert.deepEqual(delays,[5_000,5_000]);
  const submission=api.calls[0]!;
  assert.match(submission.idempotencyKey!,/^cue-card-v1-[a-f0-9]{64}$/);
  assert.ok(submission.body instanceof FormData);
  const form=submission.body;
  assert.deepEqual([...form.keys()],["file","schema","instructions","language","output_format","mode","model"]);
  const uploaded=form.get("file");
  assert.ok(uploaded instanceof File);
  assert.equal(uploaded.name,"cue-card.png");
  assert.equal(uploaded.type,"image/png");
  assert.deepEqual(new Uint8Array(await uploaded.arrayBuffer()),png);
  const schema=JSON.parse(String(form.get("schema")));
  assert.equal(schema.type,"object");
  assert.deepEqual(Object.keys(schema.properties),["materials","steps","stop_condition"]);
  assert.equal(schema.properties.materials.items.type,"string");
  assert.equal(schema.properties.steps.items.type,"string");
  assert.equal(schema.properties.stop_condition.type,"string");
  assert.match(String(form.get("instructions")),/Do not translate/);
  assert.equal(form.get("language"),"ml-IN");
  assert.equal(form.get("mode"),"basic");
  assert.equal(form.get("output_format"),"json");
  assert.equal(form.get("model"),"sarvam-vision-v1");
  assert.equal(parsed.status,"completed");
  assert.equal(parsed.reviewRequired,true);
  assert.equal(parsed.manualFallback,false);
  assert.deepEqual(parsed.usage,{total:1,processed:1,succeeded:1,failed:0});
  assert.deepEqual(parsed.materials[0],{
    value:"കടലാസ്",confidence:0.95,needsReview:true,
    sources:[{page:1,documentId:"card-fixture",box:{kind:"bbox",bounds:[0.1,0.2,0.6,0.5]}}],
  });
  assert.deepEqual(parsed.steps[0]?.sources[0]?.box,{kind:"region",bounds:[0.1,0.2,0.6,0.5]});
  assert.equal(parsed.stopCondition.value,"അയഞ്ഞാൽ നിർത്തുക");
  assert.doesNotMatch(JSON.stringify(parsed),/private-photo|source_map|release|approved/);
});

test("missing opt-in, unsupported language, empty/oversized/mislabeled images and invalid idempotency reject before network",async()=>{
  const api=scripted();
  for (const invalid of [
    {...input,consent:false}, {...input,language:"or-IN"},
    {...input,image:new Uint8Array()}, {...input,image:new Uint8Array(CUE_CARD_MAX_BYTES+1)},
    {...input,image:new Uint8Array(100)}, {...input,image:png.subarray(0,20)},
    {...input,image:new Uint8Array([255,216,255,0,...Array(30).fill(0),255,217])},
    {...input,idempotencyKey:"key/path"},
  ]) await assert.rejects(()=>extractCueCard(api.request,invalid,immediate));
  assert.equal(api.calls.length,0);
});

test("JPEG signature/dimensions determine type independently of any filename; supports Odia code",async()=>{
  const api=scripted(create("completed"),result());
  await extractCueCard(api.request,{...input,image:jpeg,language:"od-IN",idempotencyKey:"test-card"},immediate);
  const body=api.calls[0]!.body;
  assert.ok(body instanceof FormData);
  const file=body.get("file");
  assert.ok(file instanceof File);
  assert.equal(file.type,"image/jpeg");
  assert.equal(file.name,"cue-card.jpg");
  assert.equal(body.get("language"),"od-IN");
  assert.equal(api.calls[0]!.idempotencyKey,"test-card");
});

test("identical image and language use a stable key; changed bytes or language use a different key",async()=>{
  const a=scripted(create("completed"),result());
  const b=scripted(create("completed"),result());
  const c=scripted(create("completed"),result());
  const d=scripted(create("completed"),result());
  await extractCueCard(a.request,input,immediate);
  await extractCueCard(b.request,{...input,image:new Uint8Array(png)},immediate);
  await extractCueCard(c.request,{...input,language:"en-IN"},immediate);
  await extractCueCard(d.request,{...input,image:jpeg},immediate);
  assert.equal(a.calls[0]!.idempotencyKey,b.calls[0]!.idempotencyKey);
  assert.notEqual(a.calls[0]!.idempotencyKey,c.calls[0]!.idempotencyKey);
  assert.notEqual(a.calls[0]!.idempotencyKey,d.calls[0]!.idempotencyKey);
  assert.deepEqual(a.calls.map(x=>x.method),["POST","GET"]); // terminal idempotent response skips status polling
});

test("partial completion keeps only typed field candidates, requires manual fallback and never invents missing stop condition",async()=>{
  const partial={
    ...result("partially_completed"),
    result:{materials:["കടലാസ്",12],steps:["മടക്കുക",null],stop_condition:null},
    annotations:{materials:[annotation(),annotation()],steps:[annotation("bbox_norm",0.4),annotation()],stop_condition:{confidence:0,sources:[]}},
  };
  const api=scripted(create("partially_completed"),partial);
  const parsed=await extractCueCard(api.request,input,immediate);
  assert.equal(parsed.status,"partially_completed");
  assert.equal(parsed.manualFallback,true);
  assert.equal(parsed.reviewRequired,true);
  assert.equal(parsed.materials[1]?.value,null);
  assert.equal(parsed.steps[1]?.value,null);
  assert.equal(parsed.stopCondition.value,null);
  assert.ok(parsed.manualReviewReasons.some(x=>/partial completion/.test(x)));
  assert.ok(parsed.manualReviewReasons.some(x=>/stop condition/.test(x)));
});

test("untrusted or absent annotations never synthesize evidence, invalid boxes and mismatched index fallback", async()=>{
  const data={...result(),annotations:{
    materials:[annotation("bbox_norm",1,2)], // no page two for a single image
    steps:[{confidence:1.3,sources:[{...annotation().sources[0],bbox_norm:[0.8,0.1,0.2,0.5]}]},{}],
    stop_condition:undefined,
  }};
  const api=scripted(create("completed"),data);
  const parsed=await extractCueCard(api.request,input,immediate);
  assert.equal(parsed.manualFallback,true);
  assert.deepEqual(parsed.materials[0]?.sources,[]);
  assert.equal(parsed.steps[0]?.sources[0]?.box,null);
  assert.equal(parsed.steps[0]?.confidence,null);
  assert.deepEqual(parsed.stopCondition.sources,[]);
  assert.equal(parsed.stopCondition.confidence,null);
  assert.ok(parsed.manualReviewReasons.length>=3);
});

test("failure and rejection are explicit terminal results without a result request",async()=>{
  for(const status of ["failed","rejected"]) {
    const api=scripted(create(),create(status));
    const parsed=await extractCueCard(api.request,input,immediate);
    assert.equal(parsed.status,status);
    assert.equal(parsed.manualFallback,true);
    assert.equal(parsed.steps.length,0);
    assert.equal(api.calls.length,2);
  }
});

test("bad job IDs or status and mismatched result fail closed",async()=>{
  for(const created of [{job_id:"foo/bar",status:"pending"},{job_id:jobId,status:"foo"}, {}]) {
    const api=scripted(created);
    const parsed=await extractCueCard(api.request,input,immediate);
    assert.equal(parsed.status,"invalid_response");
    assert.equal(api.calls.length,1);
  }
  for(const bad of [{...create("completed"),job_id:"other-job"},{...create("completed"),pipeline:"digitise"}]) {
    const api=scripted(create(),bad);
    const parsed=await extractCueCard(api.request,input,immediate);
    assert.equal(parsed.status,"invalid_response");
    assert.equal(api.calls.length,2);
  }
  for(const bad of [{...result(),job_id:"other"},{...result(),type:"digitise"},{...result(),status:"running"},{...result(),result:[]}]){
    const api=scripted(create("completed"),bad);
    const parsed=await extractCueCard(api.request,input,immediate);
    assert.equal(parsed.status,"invalid_response");
    assert.equal(parsed.manualFallback,true);
  }
});

test("invalid single-page usage, oversized arrays, absent annotations and nonliteral control content require fallback",async()=>{
  const data={...result(),
    usage:{pages_total:2,pages_processed:2,pages_succeeded:2,pages_failed:0},
    result:{materials:Array(21).fill("thing"),steps:["\0unsafe"],stop_condition:"a".repeat(1001)},
    annotations:null,
  };
  const api=scripted(create("completed"),data);
  const parsed=await extractCueCard(api.request,input,immediate);
  assert.equal(parsed.usage,null);
  assert.equal(parsed.manualFallback,true);
  assert.equal(parsed.materials.length,0);
  assert.equal(parsed.steps[0]?.value,null);
  assert.equal(parsed.stopCondition.value,null);
});

test("bounded polls and deadline leave job reference but do not resubmit or request a running result",async()=>{
  const api=scripted(create(),...Array.from({length:12},()=>create("running")));
  const parsed=await extractCueCard(api.request,input,{sleep:async()=>{},now:()=>0});
  assert.equal(parsed.status,"timed_out");
  assert.equal(parsed.jobId,jobId);
  assert.equal(api.calls.length,13);
  assert.equal(api.calls.filter(x=>x.method==="POST").length,1);
  const slow=scripted(create());
  let time=0;
  const delayed=await extractCueCard(slow.request,input,{now:()=>time,sleep:async()=>{time=91_000;}});
  assert.equal(delayed.status,"timed_out");
  assert.equal(slow.calls.length,1);
});

test("upstream failures never reveal raw exception text or retry",async()=>{
  const api=scripted(create(),new Error("private raw photo and secret credential"));
  const parsed=await extractCueCard(api.request,input,immediate);
  assert.equal(parsed.status,"unavailable");
  assert.equal(parsed.jobId,jobId);
  assert.equal(api.calls.length,2);
  assert.doesNotMatch(JSON.stringify(parsed),/private raw photo|secret credential/);
});
