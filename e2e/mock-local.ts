import { createServer } from "node:http";
import { resolve } from "node:path";
import { createLocalOperator } from "../src/local-operator.ts";
import { paperParcelDraft } from "../src/fixture.ts";
import { parseGraph } from "../src/graph.ts";
import { teacherQaResult } from "../src/labs/teacher-qa.ts";
import { Buffer } from "node:buffer";

// Test-only provider. Never calls a cloud service; no credentials.
const origin="http://127.0.0.1:4174";
const server=createServer(createLocalOperator({origin,staticDir:resolve("out"),cooldownMs:0,provider:{
  async draft(input){
    const graph=paperParcelDraft();
    if("clip" in input){const wav=Buffer.from(input.clip);if(wav.toString("ascii",0,4)!=="RIFF"||wav.readUInt32LE(24)!==16000||wav.readUInt16LE(22)!==1||wav.readUInt16LE(34)!==16)throw new Error("Audio fixture did not reach the provider as PCM WAV");graph.title="Compiled audio test lesson";}else graph.title="Compiled test lesson";
    return {schemaVersion:1,graph};
  },
  async speak(){return Buffer.from("mock audio response");},
},
// A session address that can never be reached: .invalid does not resolve, and the page policy only allows sarvam.ai hosts.
// The browser tests play the session themselves by routing this address.
voice:async()=>({url:"wss://voice-mock.invalid/session?signature=test",reference_id:"mock-voice-1"}),
teacherQa:true,labs:async (body)=>{
  const value=body as {kind:string;graph?:{nodes:{id:string;anchor:{quote:string;segmentId:string}}[]};nodeId?:string;consent?:boolean};
  if(!value.consent)throw new Error("Consent required.");
  if(value.kind==="rehearse"){
    const node=value.graph?.nodes.find(n=>n.id===value.nodeId);if(!node)throw new Error("Step missing.");
    return {model:"glm5.3-flash",questions:[{nodeId:node.id,evidenceId:node.anchor.segmentId,exactQuote:node.anchor.quote,question:"Which flap should I use?"}]};
  }
  if(value.kind==="teacher-qa"){
    // A fixed reviewer reply about the synthetic fixture, checked by the real verifier against the draft that was sent:
    // one suggestion quotes the teacher's exact Malayalam words, the other quotes words the draft does not contain.
    const step=paperParcelDraft().nodes.find(node=>node.id==="retuck")!;
    return teacherQaResult(parseGraph(value.graph),JSON.stringify([
      {segmentId:step.anchor.segmentId,quote:step.cueAnchor!.quote,concern:"Say how far the top point must go in before it counts as hidden."},
      {segmentId:step.anchor.segmentId,quote:"These words are not in the draft.",concern:"Check this step."},
    ]));
  }
  if(value.kind==="triage")return {model:"sarvam-prism",disposition:"suggestion",route:"ambiguity",probability:.95};
  throw new Error("This test provider only supports text labs.");
}}));
server.listen(4174,"127.0.0.1");
