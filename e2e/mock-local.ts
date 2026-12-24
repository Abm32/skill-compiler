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
    return {schemaVersion:1,graph};
  },
  async speak(){return Buffer.from("mock audio response");},
}}));
server.listen(4174,"127.0.0.1");
