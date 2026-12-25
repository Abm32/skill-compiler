import { Buffer } from "node:buffer";
import { z } from "zod";
import { parseGraph } from "../graph.ts";
import { rehearse } from "./rehearse.ts";
import { triage } from "./triage.ts";
import { dictateClip } from "./dictate.ts";
import { extractCueCard } from "./document.ts";
import { createSignedMediaTransfer, readPracticeDubOutputs, startPracticeDub, type PracticeDub, type SignedMediaTransfer } from "./dubbing.ts";
import type { LabJson } from "./contracts.ts";
import { LabError } from "./transport.ts";
import { buildTeacherQaMessage, teacherQaResult } from "./teacher-qa.ts";
import type { TeacherQaAgent } from "./teacher-qa-agent.ts";

const consent=z.literal(true);
const lang=z.enum(["en-IN","bn-IN","gu-IN","hi-IN","kn-IN","ml-IN","mr-IN","od-IN","pa-IN","ta-IN","te-IN"]);
const base64=z.string().min(4).max(1_400_000).regex(/^[A-Za-z0-9+/]+={0,2}$/u);
const nodeId=z.string().min(1).max(64);
const payload=z.discriminatedUnion("kind",[
  z.strictObject({kind:z.literal("rehearse"),consent,graph:z.unknown(),nodeId}),
  z.strictObject({kind:z.literal("triage"),consent,graph:z.unknown(),nodeId,message:z.string().trim().min(1).max(500)}),
  z.strictObject({kind:z.literal("document"),consent,syntheticCard:z.literal(true),language:lang,imageBase64:base64}),
  z.strictObject({kind:z.literal("dictate"),consent,language:lang,wavBase64:base64}),
  z.strictObject({kind:z.literal("dubbing-start"),consent,syntheticSingleSpeaker:z.literal(true),sourceLanguage:lang,targetLanguage:lang,wavBase64:base64}),
  z.strictObject({kind:z.literal("dubbing-output"),consent}),
  z.strictObject({kind:z.literal("teacher-qa"),consent,graph:z.unknown()}),
]);
/** signal aborts when the caller goes away; only the draft review acts on it. */
export type LabsOperator = (body:unknown,signal?:AbortSignal)=>Promise<unknown>;
export function createLabsOperator(request:LabJson,transfer:SignedMediaTransfer=createSignedMediaTransfer(),teacherQa?:TeacherQaAgent):LabsOperator {
  // Keep provider job identifiers server-side. A caller cannot request an arbitrary job.
  let dub:PracticeDub|undefined, dubAttempted=false;
  return async (body:unknown,signal?:AbortSignal) => {
    const parsed=payload.safeParse(body);
    if(!parsed.success)throw new LabError("Consent and bounded lab inputs are required.");
    const data=parsed.data;
    try {
      switch(data.kind){
        case "rehearse": return await rehearse(request,{graph:parseGraph(data.graph),nodeId:data.nodeId});
        case "triage": return await triage(request,{graph:parseGraph(data.graph),nodeId:data.nodeId,message:data.message});
        case "document": return await extractCueCard(request,{consent:true,language:data.language,image:new Uint8Array(Buffer.from(data.imageBase64,"base64"))});
        case "dictate": return await dictateClip(request,{consent:true,language:data.language,clip:new Uint8Array(Buffer.from(data.wavBase64,"base64"))});
        case "dubbing-start":
          if(dubAttempted)throw new LabError("One dubbing job per local studio session. Check the existing job before restarting.");
          dubAttempted=true;
          dub=await startPracticeDub(request,transfer,{consent:true,syntheticSingleSpeaker:true,sourceLanguage:data.sourceLanguage,targetLanguage:data.targetLanguage,clip:new Uint8Array(Buffer.from(data.wavBase64,"base64"))});
          return {status:"processing",reviewRequired:true};
        case "dubbing-output": {
          if(!dub)throw new LabError("No dubbing job was started in this session.");
          const result=await readPracticeDubOutputs(request,transfer,dub);
          if(!result)return {status:"processing",reviewRequired:true};
          return {status:"completed",targetLanguage:result.targetLanguage,audioBase64:Buffer.from(result.audio).toString("base64"),subtitles:result.subtitles,reviewRequired:true};
        }
        case "teacher-qa": {
          if(!teacherQa)throw new LabError("Review draft is not configured. Set SARVAM_TEACHER_QA_AGENT_ID on the local operator and restart it.");
          // The agent receives the built message and nothing else; its reply is checked against this exact draft.
          const graph=parseGraph(data.graph);
          let message:string;
          try { message=buildTeacherQaMessage(graph); } catch(error) { throw new LabError((error as Error).message); }
          return teacherQaResult(graph,await teacherQa(message,signal));
        }
      }
    } catch(error) {
      if(error instanceof LabError)throw error;
      throw new LabError("Lab could not complete. Your lesson remains unchanged. For an asynchronous job, check the workspace before retrying.");
    }
  };
}
