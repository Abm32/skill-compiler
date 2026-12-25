import assert from "node:assert/strict";
import { test } from "node:test";
import { Buffer } from "node:buffer";
import { Sarvam, OperatorError } from "../src/sarvam.ts";
import { validateGraph } from "../src/graph.ts";
import { createProject, editCue, exampleCorrection, reviewDraft, publish, exportRelease } from "../src/project.ts";

const src = "ഒരു ചതുരക്കടലാസ് വയ്ക്കുക.\nമൂല മടക്കുക.";
const proposal = {
  title: "Paper fold", nodes: [
    {id:"start",kind:"start",anchor:{segmentId:"s1",quote:"ഒരു ചതുരക്കടലാസ് വയ്ക്കുക."}},
    {id:"finish",kind:"finish",anchor:{segmentId:"s2",quote:"മൂല മടക്കുക."}},
  ], edges:[{from:"start",to:"finish",label:""}],
};
const chat = (p: unknown) => ({choices:[{finish_reason:"stop",message:{content:JSON.stringify(p)}}]});
const response = (value: unknown) => new Response(JSON.stringify(value),{headers:{"content-type":"application/json"}});
const input = {transcript:src,sourceLanguage:"ml-IN",targetLanguage:"en-IN"};
function stub(fn: (url:string, options: RequestInit) => Response | Promise<Response>): typeof fetch {
  return (async (url,options) => fn(String(url),options??{})) as typeof fetch;
}
test("adapter uses exact provider endpoint and preserves source quotes; translations never add review", async () => {
  const paths:string[]=[];
  const sarvam = new Sarvam("test-key",stub((url,options)=>{
    assert.ok(url.startsWith("https://api.sarvam.ai/"));
    assert.equal(new Headers(options.headers).get("api-subscription-key"),"test-key");
    assert.equal(options.redirect,"error");
    paths.push(new URL(url).pathname);
    if(url.endsWith("/v2/chat/completions")) return response(chat(proposal));
    assert.ok(url.endsWith("/translate"));
    const data=JSON.parse(String(options.body));
    assert.equal(data.source_language_code,"ml-IN");
    return response({translated_text:data.input.includes("ചതുര")?"Place a square sheet.":"Fold the corner."});
  }));
  const result=await sarvam.draft(input);
  assert.deepEqual(paths,["/v2/chat/completions","/translate","/translate"]);
  assert.equal(result.graph.nodes[0]!.instruction,proposal.nodes[0]!.anchor.quote);
  assert.equal(result.graph.nodes[0]!.translation,"Place a square sheet.");
  assert.deepEqual(validateGraph(result.graph),[]);
  assert.equal("review" in result,false);
  assert.equal("sourceTimings" in result,false);
});
test("hallucinated quotes reject before translation or review", async () => {
  const copy=structuredClone(proposal);
  copy.nodes[0]!.anchor.quote="not spoken";
  let calls=0;
  const sarvam=new Sarvam("test-key",stub(()=>{ calls++; return response(chat(copy)); }));
  await assert.rejects(sarvam.draft(input),/quote does not match/);
  assert.equal(calls,1);
});
test("model may not add approval fields",async()=>{
  const value={...proposal,approved:true};
  const sarvam=new Sarvam("test-key",stub(()=>response(chat(value))));
  await assert.rejects(sarvam.draft(input),/unsupported graph proposal/);
});
test("unsupported language, empty and oversized input fail without network",async()=>{
  let calls=0;
  const sarvam=new Sarvam("test-key",stub(()=>{calls++;return response(chat(proposal));}));
  await assert.rejects(sarvam.draft({...input,sourceLanguage:"xx"}),OperatorError);
  await assert.rejects(sarvam.draft({...input,transcript:" "}),OperatorError);
  await assert.rejects(sarvam.draft({...input,transcript:"a".repeat(4001)}),OperatorError);
  assert.equal(calls,0);
  assert.throws(()=>new Sarvam(" "),/SARVAM_API_KEY/);
});
test("HTTP and malformed provider responses have bounded, nonsecret error messages",async()=>{
  const sarvam=new Sarvam("test-key",stub(()=>new Response("secret echoed by provider",{status:429})));
  await assert.rejects(sarvam.draft(input),{message:"Sarvam returned HTTP 429."});
  const malformed=new Sarvam("test-key",stub(()=>new Response("not json")));
  await assert.rejects(malformed.draft(input),{message:"Expected valid JSON."});
  const timeout=new Sarvam("test-key",stub(()=>{throw new Error("test-key");}));
  await assert.rejects(timeout.draft(input),{message:"Sarvam request failed or timed out."});
});
test("invalid WAV does not get uploaded",async()=>{
  let n=0;
  const sarvam=new Sarvam("test-key",stub(()=>{n++;return response({});}));
  await assert.rejects(sarvam.draft({clip:new Uint8Array(32),sourceLanguage:"ml-IN",targetLanguage:"en-IN"}),/PCM WAV/);
  assert.equal(n,0);
});
test("speech accepts only graph with matching local review and returns validated WAV bytes",async()=>{
  const c=exampleCorrection;
  const p=editCue(createProject(),c.nodeId,c.sourceCue,c.learnerCue);
  const approved=publish(reviewDraft(reviewDraft(p,"source"),"translation"));
  const exported=JSON.parse(exportRelease(approved,1));
  // Mock response only; not a real speech recording or live provider result.
  const wav=Buffer.alloc(46);
  wav.write("RIFF",0);wav.writeUInt32LE(38,4);wav.write("WAVE",8);
  let calls=0;
  const sarvam=new Sarvam("test-key",stub((url)=>{
    assert.ok(url.endsWith("/text-to-speech"));
    calls++;
    return response({audios:[wav.toString("base64")]});
  }));
  const invalid={...exported,review:{source:"stale",translation:"stale"}};
  await assert.rejects(sarvam.speak(invalid,"tuck"),/current source/);
  assert.equal(calls,0);
  assert.deepEqual(await sarvam.speak(exported,"tuck"),wav);
  assert.equal(calls,1);
});
