import {z} from "zod";
import {readBoundedJson} from "./transport.ts";

// Server-only. Asks Sarvam Voice Agents for one single-use signed WebSocket address, which the
// browser SDK then opens itself. One fixed host and path shape, built only from server
// configuration: nothing a caller sends reaches the upstream URL or its headers.
const base = "https://apps.sarvam.ai/api/app-runtime/";

// One address opens one voice session, billed to the workspace at a price this app does not know.
// ponytail: the operator cannot end or time a session once the browser holds the address, so the
// 90 s limit (voiceCheckinMaxSessionMs) is enforced only by the screen. All the server can hold is
// how many addresses it issues and how often. For a hard ceiling, set a call limit on the agent in
// Sarvam.
/** Shortest gap between two upstream requests. Longer than the request timeout, so two never overlap. */
export const voiceCheckinCooldownMs = 20_000;
/** Addresses one operator process will issue. Restart the operator to issue more. */
export const voiceCheckinMaxPerRun = 5;
const requestTimeoutMs = 15_000;

const variables = {
  key:"SARVAM_VOICE_API_KEY", orgId:"SARVAM_VOICE_ORG_ID", workspaceId:"SARVAM_VOICE_WORKSPACE_ID",
  appId:"SARVAM_VOICE_APP_ID", version:"SARVAM_VOICE_AGENT_VERSION",
} as const;
export type VoiceCheckinConfig = Record<keyof typeof variables,string>;
/** What the SDK expects from its signed-address request. */
export type VoiceCheckinAddress = {url:string; reference_id:string};
export type VoiceCheckin = ()=>Promise<VoiceCheckinAddress>;
/** status is the HTTP status the operator answers with; retryAfter is in seconds. */
export class VoiceCheckinError extends Error {
  constructor(readonly status:number, message:string, readonly retryAfter?:number){super(message);}
}

/** All five variables, or undefined when any is missing: the feature is then not configured. */
export function voiceCheckinConfig(env:Record<string,string|undefined>):VoiceCheckinConfig|undefined {
  const values=Object.entries(variables).map(([field,name])=>[field,env[name]?.trim()??""] as const);
  return values.every(([,value])=>value)?Object.fromEntries(values) as VoiceCheckinConfig:undefined;
}

// The IDs are placed in a URL path, so only plain path-safe tokens are accepted.
const pathId = /^(?!\.+$)[A-Za-z0-9._~-]{1,120}$/u;
const reply = z.object({url:z.string().max(4_096), reference_id:z.string().regex(/^[\x21-\x7E]{1,200}$/u)});
const seconds = /^[1-9]\d{0,3}$/u;

export function createVoiceCheckin(config:VoiceCheckinConfig, options:{send?:typeof fetch; now?:()=>number}={}):VoiceCheckin {
  // Messages name the variable and never its value.
  if(!/^[\x21-\x7E]{1,400}$/u.test(config.key))throw new Error(variables.key+" is not a usable key.");
  for(const field of ["orgId","workspaceId","appId"] as const) {
    if(!pathId.test(config[field]))throw new Error(variables[field]+" is not a usable ID.");
  }
  if(!/^[1-9]\d{0,5}$/u.test(config.version))throw new Error(variables.version+" must be a positive whole number.");
  const address=base+"orgs/"+config.orgId+"/workspaces/"+config.workspaceId+"/apps/"+config.appId
    +"/url?interaction_type=call&version="+config.version;
  const send=options.send??fetch, now=options.now??Date.now;
  let issued=0, last=Number.NEGATIVE_INFINITY;

  return async () => {
    if(issued>=voiceCheckinMaxPerRun)throw new VoiceCheckinError(429,"This operator run has issued all "+voiceCheckinMaxPerRun+" of its voice check-ins. Restart the local operator when ready.");
    const wait=last+voiceCheckinCooldownMs-now();
    if(wait>0)throw new VoiceCheckinError(429,"Wait before starting another voice check-in.",Math.ceil(wait/1_000));
    last=now();
    let response:Response;
    try {
      response=await send(address,{
        method:"GET", headers:{"x-api-key":config.key,accept:"application/json"},
        redirect:"error", credentials:"omit", signal:AbortSignal.timeout(requestTimeoutMs),
      });
    } catch { throw new VoiceCheckinError(502,"Sarvam could not be reached for a voice check-in."); }
    if(!response.ok) {
      await response.body?.cancel();
      const status=response.status;
      if(status===429) {
        const hint=response.headers.get("x-retry-after")??response.headers.get("retry-after")??"";
        throw new VoiceCheckinError(429,"Sarvam is limiting voice sessions for now. Try again later.",seconds.test(hint)?Number(hint):undefined);
      }
      throw new VoiceCheckinError(502,status===401||status===403
        ? "Sarvam refused the Voice Agents key (HTTP "+status+"). Check "+variables.key+" on the local operator; the main SARVAM_API_KEY does not work for Voice Agents."
        : status===404 ? "Sarvam could not find the configured voice agent or version (HTTP 404)."
        : "Sarvam returned HTTP "+status+" for the voice check-in.");
    }
    const parsed=reply.safeParse(await readBoundedJson(response,16_000).catch(()=>undefined));
    const target=parsed.success&&URL.canParse(parsed.data.url)?new URL(parsed.data.url):undefined;
    if(!parsed.success||!target||target.protocol!=="wss:"||!target.hostname.endsWith(".sarvam.ai")||target.username||target.password) {
      throw new VoiceCheckinError(502,"Sarvam did not return a usable voice session address.");
    }
    issued++;
    return {url:parsed.data.url,reference_id:parsed.data.reference_id};
  };
}
