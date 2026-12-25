import type { LabJson, LabRequest } from "./contracts.ts";

export class LabError extends Error {}

const origin = "https://api.sarvam.ai";
const allowed = [
  /^\/v2\/chat\/completions$/,
  /^\/v2\/systemone$/,
  /^\/v2\/dictate$/,
  /^\/doc-ai\/v1\/job\/extract$/,
  /^\/doc-ai\/v1\/job\/[A-Za-z0-9_-]{1,120}\/(status|results)$/,
  /^\/dubbing\/jobs$/,
  /^\/dubbing\/jobs\/[A-Za-z0-9_-]{1,120}\/(start|live-status|export-status)$/,
];
/** Read a JSON body, stopping as soon as it passes maxBytes. */
export async function readBoundedJson(response:Response,maxBytes:number):Promise<unknown> {
  if(!response.body) throw new LabError("Sarvam returned no response.");
  const reader=response.body.getReader();
  let bytes=0;
  const chunks:Uint8Array[]=[];
  try {
    for (;;) {
      const next=await reader.read();
      if(next.done)break;
      bytes+=next.value.byteLength;
      if(bytes>maxBytes){await reader.cancel();throw new LabError("Sarvam response exceeded the lab limit.");}
      chunks.push(next.value);
    }
  } finally {reader.releaseLock();}
  const combined=new Uint8Array(bytes);
  let offset=0;for(const chunk of chunks){combined.set(chunk,offset);offset+=chunk.byteLength;}
  return JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(combined)) as unknown;
}
// Strict, server-only allowlist; not a user-supplied upstream proxy.
export function createLabJson(key: string, send: typeof fetch = fetch): LabJson {
  if (!key.trim()) throw new LabError("Configure SARVAM_API_KEY in a trusted local terminal.");
  return async ({path, method = "POST", body, idempotencyKey, maxResponseBytes = 96_000}: LabRequest) => {
    if (!allowed.some(pattern=>pattern.test(path)) || !Number.isSafeInteger(maxResponseBytes) || maxResponseBytes<1 || maxResponseBytes>2_000_000) {
      throw new LabError("Unsupported lab request.");
    }
    const headers = new Headers({"api-subscription-key": key, accept:"application/json"});
    if (idempotencyKey) {
      if (!/^[A-Za-z0-9_-]{1,120}$/.test(idempotencyKey)) throw new LabError("Invalid request identifier.");
      headers.set("Idempotency-Key",idempotencyKey);
    }
    const payload = body instanceof FormData ? body : body ? JSON.stringify(body) : undefined;
    if (typeof payload==="string") headers.set("content-type","application/json");
    try {
      const response = await send(origin+path,{method,headers,body:payload,redirect:"error",credentials:"omit",signal:AbortSignal.timeout(30_000)});
      if(!response.ok){await response.body?.cancel();throw new LabError("Sarvam returned HTTP "+response.status+".");}
      return await readBoundedJson(response,maxResponseBytes);
    }catch(error){if(error instanceof LabError)throw error;throw new LabError("Sarvam lab request failed or returned invalid data.");}
  };
}
