import { randomBytes, timingSafeEqual } from "node:crypto";
import { readFile, realpath, stat } from "node:fs/promises";
import type { IncomingMessage, ServerResponse } from "node:http";
import { extname, resolve, sep } from "node:path";
import { Buffer } from "node:buffer";
import { OperatorError, compileBody, maxClipBytes, speakBody, type LocalProvider } from "./sarvam.ts";
import type { LabsOperator } from "./labs/operator.ts";
import { LabError } from "./labs/transport.ts";
import { voiceCheckinConsent, voiceCheckinConsentHeader } from "./labs/voice-checkin.ts";
import { VoiceCheckinError, type VoiceCheckin } from "./labs/voice-checkin-address.ts";

export type { LocalProvider };
const maxBodyBytes=1_600_000;
const jsonType="application/json; charset=utf-8";
const cookieName="skill_local_session";
// The path the voice SDK requests when its baseUrl is /api/operator/voice/. The IDs in it are placeholders and are ignored.
const voiceRoute=/^\/api\/operator\/voice\/orgs\/[^/]+\/workspaces\/[^/]+\/apps\/[^/]+\/url$/u;
const mediaTypes:Record<string,string>={".html":"text/html; charset=utf-8",".js":"application/javascript; charset=utf-8",".css":"text/css; charset=utf-8",".json":jsonType,".txt":"text/plain; charset=utf-8",".woff":"font/woff",".woff2":"font/woff2",".svg":"image/svg+xml",".png":"image/png",".ico":"image/x-icon",".jpg":"image/jpeg",".webp":"image/webp"};

class RequestError extends Error {constructor(readonly status:number,message:string){super(message);}}
function fail(status:number,message:string):never {throw new RequestError(status,message);}
// With a voice check-in configured, pages may also open the signed wss: address on a sarvam.ai
// subdomain (the only kind the operator hands out) and load the voice SDK's audio worklet from a blob: URL.
function secureHeaders(res:ServerResponse,voice:boolean) {
  res.setHeader("X-Content-Type-Options","nosniff");
  res.setHeader("Referrer-Policy","no-referrer");
  res.setHeader("Content-Security-Policy","default-src 'self'; script-src 'self' 'unsafe-inline'"+(voice?" blob:":"")+"; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; media-src 'self' blob: data:; connect-src 'self'"+(voice?" wss://*.sarvam.ai":"")+"; frame-ancestors 'none'; object-src 'none'; base-uri 'none'; form-action 'self'");
  res.setHeader("Permissions-Policy","microphone=(self), camera=(), geolocation=()");
  res.setHeader("Cache-Control","no-store");
}
function sendJson(res:ServerResponse,status:number,value:unknown) {
  res.statusCode=status;res.setHeader("Content-Type",jsonType);res.end(JSON.stringify(value));
}
function sessionMatches(header:string|undefined,token:string) {
  const candidate=header?.split(";").map(x=>x.trim()).find(x=>x.startsWith(cookieName+"="))?.slice(cookieName.length+1);
  if(!candidate||candidate.length!==token.length)return false;
  const bytes=Buffer.from(candidate),expected=Buffer.from(token);
  return bytes.length===expected.length&&timingSafeEqual(bytes,expected);
}
async function readJson(req:IncomingMessage):Promise<unknown> {
  if(!req.headers["content-type"]?.split(";")[0]?.trim().toLowerCase().match(/^application\/json$/))fail(415,"Send JSON only.");
  const stated=req.headers["content-length"];
  if(stated&&(!/^\d+$/.test(stated)||Number(stated)>maxBodyBytes))fail(413,"Request is too large.");
  const chunks:Buffer[]=[];let total=0;
  for await(const chunk of req){const bytes=Buffer.from(chunk);total+=bytes.length;if(total>maxBodyBytes)fail(413,"Request is too large.");chunks.push(bytes);}
  try{return JSON.parse(Buffer.concat(chunks,total).toString("utf8")) as unknown;}
  catch{fail(400,"Invalid JSON.");}
}
/**
 * teacherQa: whether the labs operator was given a Teacher QA agent (SARVAM_TEACHER_QA_AGENT_ID).
 * voice: issues signed voice check-in addresses (the five SARVAM_VOICE_* variables).
 */
export function createLocalOperator(options:{origin:string;staticDir:string;provider?:LocalProvider;labs?:LabsOperator;teacherQa?:boolean;voice?:VoiceCheckin;maxCalls?:number;cooldownMs?:number;now?:()=>number}) {
  const expected=new URL(options.origin);
  if(expected.protocol!=="http:"||expected.hostname!=="127.0.0.1"||!expected.port||expected.pathname!=="/"||expected.username||expected.password||expected.search||expected.hash)throw new Error("Local operator origin must be explicit loopback HTTP.");
  const token=randomBytes(32).toString("base64url");
  const now=options.now??Date.now;
  const maxCalls=options.maxCalls??12;
  const cooldown=options.cooldownMs??1500;
  let calls=0,busy=false,last=Number.NEGATIVE_INFINITY;
  const voiceCheckin=options.voice?"available":"not_configured";
  return async function handler(req:IncomingMessage,res:ServerResponse):Promise<void> {
    secureHeaders(res,!!options.voice);
    try {
      if(req.headers.host!==expected.host)fail(403,"Invalid local host.");
      const address=req.socket.remoteAddress;
      if(address!=="127.0.0.1"&&address!=="::ffff:127.0.0.1")fail(403,"Loopback requests only.");
      if(req.headers["sec-fetch-site"]&& !["same-origin","none"].includes(req.headers["sec-fetch-site"]))fail(403,"Cross-origin request refused.");
      const url=new URL(req.url??"/",expected.origin);
      if(url.origin!==expected.origin)fail(403,"Invalid request origin.");
      if(req.method==="GET"&&url.pathname==="/api/operator/status") {
        if(!sessionMatches(req.headers.cookie,token))fail(403,"Open the local studio first.");
        sendJson(res,200,{available:true,configured:!!options.provider,remaining:Math.max(0,maxCalls-calls),voiceCheckin});return;
      }
      if(req.method==="GET"&&url.pathname==="/api/operator/lab-status") {
        if(!sessionMatches(req.headers.cookie,token))fail(403,"Open the local studio first.");
        sendJson(res,200,{available:true,configured:!!options.labs,remaining:Math.max(0,maxCalls-calls),teacherQa:options.labs&&options.teacherQa?"available":"not_configured",voiceCheckin});return;
      }
      if(req.method==="GET"&&voiceRoute.test(url.pathname)) {
        // A same-origin GET carries no Origin header, so the gate is the session cookie, a same-origin
        // fetch and a header that a cross-site page cannot set without a preflight this server never answers.
        const site=req.headers["sec-fetch-site"];
        if(!sessionMatches(req.headers.cookie,token)||(req.headers.origin&&req.headers.origin!==expected.origin)||(site&&site!=="same-origin"))fail(403,"Local session or origin check failed.");
        if(req.headers[voiceCheckinConsentHeader.toLowerCase()]!==voiceCheckinConsent)fail(400,"Explicit consent to a voice check-in is required.");
        if(!options.voice)fail(503,"Configure the five SARVAM_VOICE_* variables on the local operator and restart it.");
        // Path IDs, query values and every other request header are ignored: the address comes from server configuration alone.
        sendJson(res,200,await options.voice());return;
      }
      if(url.pathname.startsWith("/api/")) {
        if(req.method!=="POST"||!["/api/operator/compile","/api/operator/speak","/api/operator/lab"].includes(url.pathname))fail(404,"Unknown local operation.");
        if(req.headers.origin!==expected.origin||!sessionMatches(req.headers.cookie,token))fail(403,"Local session or origin check failed.");
        const lab=url.pathname.endsWith("/lab");
        if(lab?!options.labs:!options.provider)fail(503,"Configure SARVAM_API_KEY on the local operator and restart it.");
        const body=await readJson(req);
        let operation:()=>Promise<unknown>;
        const compile=url.pathname.endsWith("/compile");
        if(lab) {
          if(!body||typeof body!=="object"||(body as {consent?:unknown}).consent!==true)fail(400,"Explicit lab consent is required.");
          if((body as {kind?:unknown}).kind==="teacher-qa"&&!options.teacherQa)fail(503,"Configure SARVAM_TEACHER_QA_AGENT_ID on the local operator and restart it.");
          // Tell the lab when the browser gives up, so a running agent turn can be stopped.
          const gone=new AbortController();
          res.once("close",()=>{if(!res.writableEnded)gone.abort();});
          operation=()=>options.labs!(body,gone.signal);
        } else if(compile) {
          const parsed=compileBody.safeParse(body);if(!parsed.success)fail(400,"Consent and a bounded source are required.");
          const data=parsed.data;
          const source:{transcript:string}|{clip:Uint8Array}="transcript" in data?{transcript:data.transcript}:{clip:new Uint8Array(Buffer.from(data.wavBase64,"base64"))};
          if("clip" in source&&source.clip.byteLength>maxClipBytes)fail(413,"Audio is too large.");
          operation=()=>options.provider!.draft({...source,sourceLanguage:data.sourceLanguage,targetLanguage:data.targetLanguage});
        } else {
          const parsed=speakBody.safeParse(body);if(!parsed.success)fail(400,"Consent, release and step are required.");
          operation=()=>options.provider!.speak(parsed.data.release,parsed.data.nodeId);
        }
        if(busy||calls>=maxCalls||now()-last<cooldown)fail(429,"Local request limit reached. Wait before retrying, or restart the operator when ready.");
        busy=true;calls++;last=now();
        try {
          const result=await operation();
          if(compile||lab){sendJson(res,200,result);}
          else {
            if(!Buffer.isBuffer(result))fail(502,"Unexpected speech response.");
            res.statusCode=200;res.setHeader("Content-Type","audio/wav");res.end(result);
          }
        }finally{busy=false;}
        return;
      }
      if(req.method!=="GET"&&req.method!=="HEAD")fail(405,"Method not allowed.");
      const path=decodeURIComponent(url.pathname);
      if(path.includes("\\")||path.includes("\0"))fail(400,"Invalid path.");
      const staticRoot=await realpath(options.staticDir);
      const requested=resolve(staticRoot,"."+ (path==="/"?"/index.html":path==="/labs"||path==="/labs/"?"/labs.html":path));
      if(!requested.startsWith(staticRoot+sep))fail(404,"Not found.");
      let file:string;
      try{file=await realpath(requested);}catch{fail(404,"Not found.");}
      if(!file.startsWith(staticRoot+sep)||!mediaTypes[extname(file)])fail(404,"Not found.");
      const info=await stat(file);if(!info.isFile()||info.size>40_000_000)fail(404,"Not found.");
      if(path==="/"||path==="/index.html"||path==="/labs"||path==="/labs/"||path==="/labs.html")res.setHeader("Set-Cookie",cookieName+"="+token+"; Path=/; HttpOnly; SameSite=Strict");
      res.statusCode=200;res.setHeader("Content-Type",mediaTypes[extname(file)]!);
      if(req.method==="HEAD"){res.end();return;}
      res.end(await readFile(file));
    } catch(e) {
      if(res.headersSent){res.end();return;}
      if(e instanceof RequestError)sendJson(res,e.status,{error:e.message});
      else if(e instanceof VoiceCheckinError){if(e.retryAfter)res.setHeader("X-Retry-After",String(e.retryAfter));sendJson(res,e.status,{error:e.message});}
      else if(e instanceof OperatorError||e instanceof LabError)sendJson(res,422,{error:e.message});
      else sendJson(res,500,{error:"Local operator request failed."});
    }
  };
}
