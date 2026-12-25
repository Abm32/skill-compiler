import {randomUUID} from "node:crypto";
import {setTimeout as delay} from "node:timers/promises";
import {z} from "zod";
import {LabError, readBoundedJson} from "./transport.ts";

// Sarvam Managed Agents, "send a message and wait for the reply". Server-only: one fixed host, four
// fixed routes, one configured agent. Nothing a caller supplies reaches the URL or the headers.
const base = "https://chat.sarvamclaw.sarvam.ai";
const pollMs = 1_500;
const teacherQaDeadlineMs = 90_000;
export const maxTeacherQaReplyChars = 20_000;

// Provider identifiers are placed in a URL path, so only plain tokens are accepted.
const providerId = z.string().regex(/^[A-Za-z0-9_-]{1,120}$/u);
const conversation = z.object({id:providerId});
const started = z.object({responseId:providerId});
const turnStatus = z.object({status:z.string().max(40)});
const turn = z.object({output:z.array(z.object({parts:z.array(z.object({type:z.string(),text:z.unknown().optional()}))}))});
// The only part of an error body that is read: error.details[0].reason, when it is one of these.
const refusals = {
  AGENT_NOT_DEPLOYED:"The reviewer agent has no live version, so Sarvam refused the request. Deploy the agent in its workspace, then try again.",
  END_USER_REQUIRED:"The reviewer agent needs an end user, which Review draft does not send, so Sarvam refused the request.",
  RESPONSE_STARTING:"Sarvam is still starting an earlier turn for this review. Try again in a moment.",
  AGENT_VERSION_PINNED:"The reviewer session is pinned to another agent version, so Sarvam refused the request.",
} as const;
const refusal = z.object({error:z.object({details:z.tuple([z.object({reason:z.enum(Object.keys(refusals) as [keyof typeof refusals])})],z.unknown())})});
const ended:Record<string,string> = {
  requires_action:"The Teacher QA agent asked for a tool result or an approval. Review draft only reads a text reply, so the turn was stopped.",
  failed:"The Teacher QA agent's turn failed. The draft has not changed.",
  stopped:"The Teacher QA agent's turn was stopped before it finished.",
};

/** Sends exactly this message to the configured agent and resolves with the reply text. */
export type TeacherQaAgent = (message:string, signal?:AbortSignal)=>Promise<string>;
export type TeacherQaAgentOptions = {
  send?:typeof fetch; now?:()=>number; sleep?:(ms:number, signal?:AbortSignal)=>Promise<void>;
};

export function createTeacherQaAgent(key:string, agentId:string, options:TeacherQaAgentOptions={}):TeacherQaAgent {
  if(!key.trim())throw new LabError("Configure SARVAM_API_KEY in a trusted local terminal.");
  // Loose on purpose: the ID only ever travels inside a JSON body. It is never logged or returned.
  if(!/^[\x21-\x7E]{1,200}$/u.test(agentId))throw new LabError("SARVAM_TEACHER_QA_AGENT_ID is not a usable agent ID.");
  const send=options.send??fetch, now=options.now??Date.now;
  const sleep=options.sleep??((ms,signal)=>delay(ms,undefined,{signal}).then(()=>undefined,()=>undefined));
  const headers={authorization:"Bearer "+key,"x-panja-origin":"managed_agents","content-type":"application/json"};
  let busy=false;

  return async (message,signal) => {
    if(busy)throw new LabError("A draft review is already running. Wait for it to finish.");
    busy=true;
    const deadline=now()+teacherQaDeadlineMs;
    let conversationId:string|undefined, running=false;
    // Each request is cut off by the caller's abort, the overall deadline, or 30 s, whichever is first.
    const call=async(method:"GET"|"POST", path:string, body?:unknown, maxBytes=16_000) => {
      const left=deadline-now();
      if(signal?.aborted||left<=0)throw new Error("Review ended.");
      const limit=AbortSignal.timeout(Math.min(left,30_000));
      const response=await send(base+path,{
        method, headers, body:body===undefined?undefined:JSON.stringify(body),
        redirect:"error", credentials:"omit", signal:signal?AbortSignal.any([signal,limit]):limit,
      });
      if(!response.ok) {
        const known=refusal.safeParse(await readBoundedJson(response,4_000).catch(()=>undefined));
        await response.body?.cancel().catch(()=>undefined);
        if(known.success)throw new LabError(refusals[known.data.error.details[0].reason]);
        throw new LabError("Sarvam returned HTTP "+response.status+"."+(response.status===409
          ? " Check that the Teacher QA agent is deployed and has no other turn running." : ""));
      }
      return readBoundedJson(response,maxBytes);
    };
    try {
      conversationId=conversation.parse(await call("POST","/v1/conversations",{agentId})).id;
      running=true;
      const {responseId}=started.parse(await call("POST","/v1/responses",{
        id:conversationId, stream:false,
        message:{id:randomUUID(),role:"user",parts:[{type:"text",text:message}]},
      }));
      const turnPath="/v1/conversations/"+conversationId+"/responses/"+responseId;
      for(;;) {
        await sleep(pollMs,signal);
        const {status}=turnStatus.parse(await call("GET",turnPath+"/status"));
        if(status==="in_progress")continue;
        running=status==="requires_action";
        if(status==="completed")break;
        throw new LabError(ended[status]??"Sarvam returned an unknown turn status.");
      }
      const text=turn.parse(await call("GET",turnPath,undefined,256_000)).output
        .flatMap(item=>item.parts).flatMap(part=>part.type==="text"&&typeof part.text==="string"?[part.text]:[]).join("\n");
      if(text.length>maxTeacherQaReplyChars)throw new LabError("The Teacher QA agent's reply was longer than the review limit.");
      return text;
    } catch(error) {
      const cancelled=signal?.aborted, late=now()>=deadline;
      // Best effort: a turn left running keeps using the workspace's credits.
      if(running&&conversationId) {
        await send(base+"/v1/conversations/"+conversationId+"/stop",{
          method:"POST", headers, redirect:"error", credentials:"omit", signal:AbortSignal.timeout(5_000),
        }).then(response=>response.body?.cancel()).catch(()=>undefined);
      }
      if(cancelled)throw new LabError("Review draft was cancelled. The draft has not changed.");
      if(late)throw new LabError("The Teacher QA agent did not answer within "+teacherQaDeadlineMs/1_000+" seconds, so the review was stopped. The draft has not changed.");
      if(error instanceof LabError)throw error;
      throw new LabError("The Teacher QA request failed or returned invalid data.");
    } finally { busy=false; }
  };
}
