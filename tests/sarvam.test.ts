import assert from "node:assert/strict";
import { test } from "node:test";
import { Buffer } from "node:buffer";
import { readFileSync } from "node:fs";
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
    // The whole lesson arrives as one request, one step to a line, and is answered the same way.
    assert.equal(data.input,proposal.nodes.map(node=>node.anchor.quote).join("\n"));
    return response({translated_text:"Place a square sheet.\nFold the corner."});
  }));
  const result=await sarvam.draft(input);
  assert.deepEqual(paths,["/v2/chat/completions","/translate"]);
  assert.equal(result.graph.nodes[1]!.translation,"Fold the corner.");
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
  assert.equal(calls,2,"asked once more, then given up, with nothing translated");
});
test("a proposal with a wrong quote is discarded and the next one is used",async()=>{
  const wrong=structuredClone(proposal);
  wrong.nodes[1]!.anchor.quote="Fold the corner.";
  const paths:string[]=[];
  const sarvam=new Sarvam("test-key",stub(url=>{
    paths.push(new URL(url).pathname);
    if(url.endsWith("/translate")) return response({translated_text:"Place a square sheet.\nFold the corner."});
    return response(chat(paths.length===1?wrong:proposal));
  }));
  const {graph}=await sarvam.draft(input);
  assert.deepEqual(paths,["/v2/chat/completions","/v2/chat/completions","/translate"]);
  assert.deepEqual(graph.nodes.map(node=>node.instruction),proposal.nodes.map(node=>node.anchor.quote));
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

test("all ten Indic practice languages and English use their exact mocked Translate and TTS codes", async () => {
  const {studioLanguages}=await import("../src/languages.ts");
  const {paperParcelDraft,exampleCorrectionFor}=await import("../src/fixture.ts");
  const wav=Buffer.alloc(46);
  wav.write("RIFF",0);wav.writeUInt32LE(38,4);wav.write("WAVE",8);
  for (const {code} of studioLanguages) {
    const sample=paperParcelDraft(code);
    const calls:string[]=[];
    const client=new Sarvam("test-key",stub((url,options)=>{
      const payload=JSON.parse(String(options.body));
      if(url.endsWith("/v2/chat/completions")){
        const request=JSON.parse(payload.messages[1].content);
        assert.equal(request.sourceLanguage,"ml-IN");
        assert.equal(request.targetLanguage,code);
        calls.push("chat");
        return response(chat(proposal));
      }
      if(url.endsWith("/translate")) {
        assert.equal(payload.source_language_code,"ml-IN");
        assert.equal(payload.target_language_code,code);
        calls.push("translate");
        return response({translated_text:sample.nodes[0]!.translation});
      }
      assert.ok(url.endsWith("/text-to-speech"));
      assert.equal(payload.language_code,code);
      calls.push("speak");
      return response({audios:[wav.toString("base64")]});
    }));
    const unreviewed=await client.draft({...input,targetLanguage:code});
    assert.equal(unreviewed.graph.targetLanguage,code);
    assert.equal("review" in unreviewed,false);
    const c=exampleCorrectionFor(code)!;
    const p=editCue(createProject(code),c.nodeId,c.sourceCue,c.learnerCue);
    const release=publish(reviewDraft(reviewDraft(p,"source"),"translation"));
    assert.deepEqual(await client.speak(JSON.parse(exportRelease(release,1)),"tuck"),wav);
    // The mock answers the whole-lesson request with one line for two steps, so that answer is not used
    // and each step is translated by itself.
    assert.deepEqual(calls,code==="ml-IN"?["chat","speak"]:["chat","translate","translate","translate","speak"]);
  }
});
test("the structure Sarvam proposed for a Hindi lesson on 2026-12-26 becomes a draft a teacher can finish",async()=>{
  // The nodes and edges are those of the draft the hosted compiler returned, before any edit.
  const real=JSON.parse(readFileSync(new URL("./fixtures/compile-proposal-2026-12-26.json",import.meta.url),"utf8"));
  assert.equal(real.proposal.nodes[5].kind,"choice");
  assert.equal(real.proposal.edges.filter((edge:{from:string})=>edge.from==="n6").length,1);
  const sarvam=new Sarvam("test-key",stub(url=>url.endsWith("/v2/chat/completions")?response(chat(real.proposal)):response({translated_text:"x"})));
  const {graph}=await sarvam.draft({transcript:real.transcript,sourceLanguage:real.sourceLanguage,targetLanguage:real.targetLanguage});
  // The teacher's sentences, in the order they were spoken: the retry sentence comes last, not before the step it follows.
  assert.equal(graph.nodes.map(node=>node.instruction).join(" "),real.transcript);
  assert.deepEqual(graph.nodes.map(node=>node.kind),["start","action","action","action","action","action","finish"]);
  assert.deepEqual(graph.nodes.map(node=>node.id),[1,2,3,4,5,6,7].map(n=>"step-"+n));
  assert.ok(graph.edges.every(edge=>edge.label===""));
  assert.equal(graph.repaired,true,"the draft says its structure is the compiler's, not Sarvam's");
  // What is left is only what Debug can repair: a cue for each middle step.
  assert.deepEqual(validateGraph(graph).map(issue=>issue.code+" "+issue.nodeId),[2,3,4,5,6].map(n=>"missing_cue step-"+n));
});
test("a proposal with a sound branch keeps it; one with a fault Debug cannot fix becomes plain steps in spoken order",async()=>{
  const text="ഒന്ന്.\nരണ്ട്.\nമൂന്ന്.\nനാല്.";
  const at=(n:number,quote:string)=>({segmentId:"s"+n,quote});
  const nodes=[{id:"a",kind:"start",anchor:at(1,"ഒന്ന്.")},{id:"b",kind:"choice",anchor:at(2,"രണ്ട്.")},
    {id:"c",kind:"action",anchor:at(3,"മൂന്ന്.")},{id:"d",kind:"finish",anchor:at(4,"നാല്.")}];
  const compile=async(edges:{from:string,to:string,label:string}[])=>(await new Sarvam("test-key",stub((url,options)=>url.endsWith("/v2/chat/completions")
    ?response(chat({title:"t",nodes,edges})):response({translated_text:JSON.parse(String(options.body)).input.split("\n").map(()=>"x").join("\n")})))
    .draft({transcript:text,sourceLanguage:"ml-IN",targetLanguage:"en-IN"})).graph;
  const branch=[{from:"a",to:"b",label:"then"},{from:"b",to:"c",label:"no"},{from:"b",to:"d",label:"yes"},{from:"c",to:"d",label:"then"}];
  const sound=await compile(branch);
  assert.deepEqual(sound.nodes.map(node=>node.id+":"+node.kind),["a:start","b:choice","c:action","d:finish"]);
  assert.deepEqual(sound.edges.map(edge=>edge.label),["","no","yes",""]);
  assert.equal(sound.repaired,undefined);
  const plain=["step-1:start","step-2:action","step-3:action","step-4:finish"];
  for(const [fault,edges] of [
    ["a branch with no label",branch.map(edge=>edge.label==="no"?{...edge,label:" "}:edge)],
    ["a choice with one way out",branch.filter(edge=>edge.label!=="yes")],
    ["a branch that loops back",branch.map(edge=>edge.label==="no"?{...edge,to:"a"}:edge)],
    ["two branches to one step",branch.map(edge=>edge.label==="no"?{...edge,to:"d"}:edge)],
  ] as const){
    const graph=await compile([...edges]);
    assert.deepEqual(graph.nodes.map(node=>node.id+":"+node.kind),plain,fault);
    assert.equal(graph.repaired,true,fault);
    assert.deepEqual(graph.nodes.map(node=>node.instruction),["ഒന്ന്.","രണ്ട്.","മൂന്ന്.","നാല്."],fault);
    assert.deepEqual(validateGraph(graph).map(issue=>issue.code+" "+issue.nodeId),["missing_cue step-2","missing_cue step-3"],fault);
  }
});
test("a sound proposal is never reordered, even when it differs from the spoken order",async()=>{
  const text="ഒന്ന്.\nരണ്ട്.\nമൂന്ന്.";
  const at=(n:number,quote:string)=>({segmentId:"s"+n,quote});
  // The model put the second sentence first, as a teacher who says "before that" would mean.
  const sound={title:"t",nodes:[
    {id:"n1",kind:"start",anchor:at(2,"രണ്ട്.")},{id:"n2",kind:"action",anchor:at(1,"ഒന്ന്.")},{id:"n3",kind:"finish",anchor:at(3,"മൂന്ന്.")},
  ],edges:[{from:"n1",to:"n2",label:"then"},{from:"n2",to:"n3",label:"then"}]};
  const sarvam=new Sarvam("test-key",stub(url=>url.endsWith("/v2/chat/completions")?response(chat(sound)):response({translated_text:"x"})));
  const {graph}=await sarvam.draft({transcript:text,sourceLanguage:"ml-IN",targetLanguage:"en-IN"});
  assert.deepEqual(graph.nodes.map(node=>node.id+":"+node.kind+":"+node.instruction),["n1:start:രണ്ട്.","n2:action:ഒന്ന്.","n3:finish:മൂന്ന്."]);
  assert.deepEqual(graph.edges,[{from:"n1",to:"n2",label:""},{from:"n2",to:"n3",label:""}]);
});
test("a lesson is translated in one request only when it fits and one line returns for each step",async()=>{
  const long="\u0d15".repeat(290)+".";
  const text=[1,2,3,4,5,6,7].map(n=>n+long).join("\n");
  const steps={title:"t",nodes:[1,2,3,4,5,6,7].map(n=>({id:"s"+n,kind:n===1?"start":n===7?"finish":"action",anchor:{segmentId:"s"+n,quote:n+long}})),
    edges:[1,2,3,4,5,6].map(n=>({from:"s"+n,to:"s"+(n+1),label:""}))};
  const inputs:string[]=[];
  const sarvam=new Sarvam("test-key",stub((url,options)=>{
    if(url.endsWith("/v2/chat/completions")) return response(chat(steps));
    const {input}=JSON.parse(String(options.body));
    inputs.push(input);
    return response({translated_text:"step "+input[0]});
  }));
  const {graph}=await sarvam.draft({transcript:text,sourceLanguage:"ml-IN",targetLanguage:"en-IN"});
  // 7 steps of 292 characters pass the endpoint's 2,000: no whole-lesson request is made.
  assert.equal(inputs.length,7);
  assert.ok(inputs.every(sent=>!sent.includes("\n")));
  assert.deepEqual(graph.nodes.map(node=>node.translation),[1,2,3,4,5,6,7].map(n=>"step "+n));
});
test("a cue the teacher spoke is translated on its own line of the same request",async()=>{
  const text="ഒന്ന്. കാണാം.\nരണ്ട്.";
  const cued={title:"t",nodes:[
    {id:"a",kind:"start",anchor:{segmentId:"s1",quote:"ഒന്ന്."},cueAnchor:{segmentId:"s1",quote:"കാണാം."}},
    {id:"b",kind:"finish",anchor:{segmentId:"s2",quote:"രണ്ട്."}},
  ],edges:[{from:"a",to:"b",label:""}]};
  let sent="";
  const sarvam=new Sarvam("test-key",stub((url,options)=>{
    if(url.endsWith("/v2/chat/completions")) return response(chat(cued));
    sent=JSON.parse(String(options.body)).input;
    return response({translated_text:"One.\r\n\r\n Seen. \nTwo."});
  }));
  const {graph}=await sarvam.draft({transcript:text,sourceLanguage:"ml-IN",targetLanguage:"en-IN"});
  assert.equal(sent,"ഒന്ന്.\nകാണാം.\nരണ്ട്.");
  assert.deepEqual(graph.nodes.map(node=>[node.translation,node.cue]),[["One.","Seen."],["Two.",""]]);
});
test("every later proposal Sarvam returned on 2026-12-26 becomes a draft with only cues left to add",async()=>{
  const later=JSON.parse(readFileSync(new URL("./fixtures/compile-proposals-2026-12-26-later.json",import.meta.url),"utf8"));
  const shapes:string[]=[];
  for(const lesson of [later.hindi,later.malayalam]){
    for(const proposed of lesson.proposals){
      const edges=proposed.edges as {from:string,to:string}[];
      shapes.push(edges.some(edge=>edge.from===edge.to)?"loops to itself":edges.some(edge=>edge.to<edge.from)?"loops back"
        :new Set(proposed.nodes.map((node:{anchor:{quote:string}})=>node.anchor.quote)).size<proposed.nodes.length?"one sentence twice":"part of a sentence");
      const sarvam=new Sarvam("test-key",stub((url,options)=>url.endsWith("/v2/chat/completions")?response(chat(proposed))
        :response({translated_text:JSON.parse(String(options.body)).input.split("\n").map(()=>"x").join("\n")})));
      const {graph}=await sarvam.draft({transcript:lesson.transcript,sourceLanguage:lesson.sourceLanguage,targetLanguage:"en-IN"});
      assert.ok(validateGraph(graph).every(issue=>issue.code==="missing_cue"),JSON.stringify(validateGraph(graph)));
      const quotes=graph.nodes.map(node=>node.instruction);
      assert.equal(new Set(quotes).size,quotes.length,"no sentence is two steps");
      assert.ok(graph.nodes.every(node=>!node.cueAnchor||!node.instruction.includes(node.cueAnchor.quote)),"no cue quotes its own instruction");
      assert.deepEqual(graph.nodes.map(node=>node.id),graph.nodes.map((_,index)=>"step-"+(index+1)));
      assert.equal(graph.repaired,true);
      if(lesson===later.hindi) assert.equal(quotes.join(" "),lesson.transcript,"all seven sentences, each once, in spoken order");
    }
  }
  // The fixture holds each kind of fault that was seen.
  assert.deepEqual([...new Set(shapes)].sort(),["loops back","loops to itself","one sentence twice","part of a sentence"]);
});
test("a proposal that quotes more than the hosted hold allows is refused before anything is translated",async()=>{
  const long=(n:number)=>String.fromCharCode(0x0d15+n).repeat(299)+".";
  const text=[...Array(12).keys()].map(long).join("\n");
  const big={title:"t",nodes:[...Array(8).keys()].map(n=>({id:"n"+(n+1),kind:n===0?"start":n===7?"finish":"action",
    anchor:{segmentId:"s"+(n+1),quote:long(n)},cueAnchor:{segmentId:"s"+(n+5),quote:long(n+4)}})),
    edges:[...Array(7).keys()].map(n=>({from:"n"+(n+1),to:"n"+(n+2),label:""}))};
  let translated=0;
  const sarvam=new Sarvam("test-key",stub(url=>{if(url.endsWith("/translate"))translated++;return response(url.endsWith("/translate")?{translated_text:"x"}:chat(big));}));
  // Twelve distinct quotes of 300 characters: 3,600, which fits.
  await sarvam.draft({transcript:text,sourceLanguage:"ml-IN",targetLanguage:"en-IN"});
  assert.equal(translated,12);
  // Sixteen distinct quotes of about 300 characters: over 4,600, which does not.
  const sixteen=structuredClone(big);
  sixteen.nodes.forEach((node,n)=>{node.cueAnchor={segmentId:"s"+(n+1),quote:long(n).slice(n+1)};});
  translated=0;
  const refused=new Sarvam("test-key",stub(url=>{if(url.endsWith("/translate"))translated++;return response(url.endsWith("/translate")?{translated_text:"x"}:chat(sixteen));}));
  await assert.rejects(refused.draft({transcript:text,sourceLanguage:"ml-IN",targetLanguage:"en-IN"}),/more steps than one lesson holds/);
  assert.equal(translated,0);
});
