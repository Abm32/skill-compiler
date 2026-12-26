import { createServer } from "node:http";
import { resolve } from "node:path";
import { createLocalOperator } from "../src/local-operator.ts";
import { paperParcelDraft } from "../src/fixture.ts";
import { Buffer } from "node:buffer";

// Test-only provider. Never calls a cloud service; no credentials.
const origin="http://127.0.0.1:4174";
const server=createServer(createLocalOperator({origin,staticDir:resolve("out"),cooldownMs:0,provider:{
  async draft(input){
    const graph=paperParcelDraft();
    if("clip" in input){const wav=Buffer.from(input.clip);if(wav.toString("ascii",0,4)!=="RIFF"||wav.readUInt32LE(24)!==16000||wav.readUInt16LE(22)!==1||wav.readUInt16LE(34)!==16)throw new Error("Audio fixture did not reach the provider as PCM WAV");graph.title="Compiled audio test lesson";}else graph.title="Compiled test lesson";
    // One transcript stands for a proposal the compiler had to lay out again.
    if("transcript" in input&&input.transcript.includes("വീണ്ടും"))graph.repaired=true;
    return {schemaVersion:1,graph};
  },
  async speak(){return Buffer.from("mock audio response");},
},
// A session address that can never be reached: .invalid does not resolve, and the page policy only allows sarvam.ai hosts.
// The browser tests play the session themselves by routing this address.
voice:async()=>({url:"wss://voice-mock.invalid/session?signature=test",reference_id:"mock-voice-1"}),
labs:async (body)=>{
  const value=body as {kind:string;graph?:{nodes:{id:string;anchor:{quote:string;segmentId:string}}[]};nodeId?:string;consent?:boolean};
  if(!value.consent)throw new Error("Consent required.");
  if(value.kind==="rehearse"){
    const node=value.graph?.nodes.find(n=>n.id===value.nodeId);if(!node)throw new Error("Step missing.");
    return {model:"glm5.3-flash",questions:[{nodeId:node.id,evidenceId:node.anchor.segmentId,exactQuote:node.anchor.quote,question:"Which flap should I use?"}]};
  }
  if(value.kind==="triage")return {model:"sarvam-prism",disposition:"suggestion",route:"ambiguity",probability:.95};
  throw new Error("This test provider only supports text labs.");
}}));
server.listen(4174,"127.0.0.1");
