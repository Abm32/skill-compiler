import { useEffect, useState } from "react";
import type { TeacherQaAvailability } from "../../src/labs/teacher-qa";
import type { VoiceCheckinAvailability } from "../../src/labs/voice-checkin";
export type LocalStatus={available:boolean;configured:boolean;remaining:number;hosted?:boolean;compiles?:number;voiceCheckin?:VoiceCheckinAvailability};
// The static export only ever calls the loopback operator. A live server build may call its own origin.
export const reachable=()=>process.env.SKILL_COMPILER_LIVE==="1"||(location.hostname==="127.0.0.1"&&location.protocol==="http:");
const offline={available:false,configured:false,remaining:0};
export function useLocalOperator(){
  const [status,setStatus]=useState<LocalStatus>(offline);
  async function refresh(){
    if(!reachable())return;
    try{
      const res=await fetch("/api/operator/status",{credentials:"same-origin",cache:"no-store"});
      if(!res.ok)return setStatus(offline);
      const result=await res.json() as LocalStatus;
      if(result.available===true&&typeof result.configured==="boolean"&&Number.isInteger(result.remaining))setStatus(result);
    }catch{setStatus(offline);}
  }
  useEffect(()=>{void refresh();},[]);
  return {status,refresh};
}
export type LabStatus={configured:boolean;remaining:number;hosted?:boolean;teacherQa?:TeacherQaAvailability};
/** What the operator says its labs can do. Undefined when there is no operator to ask, or it does not answer. */
export async function labStatus():Promise<LabStatus|undefined>{
  if(!reachable())return;
  try{
    const res=await fetch("/api/operator/lab-status",{credentials:"same-origin",cache:"no-store"});
    const data=await res.json() as LabStatus;
    return res.ok&&typeof data.configured==="boolean"&&Number.isInteger(data.remaining)?data:undefined;
  }catch{return;}
}
export async function localRequest(kind:"compile"|"speak"|"lab",body:unknown,signal?:AbortSignal):Promise<Response>{
  if(!reachable())throw new Error("Live requests are available only from the private local operator or a hosted live studio.");
  const res=await fetch("/api/operator/"+kind,{method:"POST",credentials:"same-origin",headers:{"content-type":"application/json"},body:JSON.stringify(body),redirect:"error",signal});
  if(!res.ok){
    const e=await res.json().catch(()=>({error:"Local operator request failed."})) as {error?:string};
    throw new Error(e.error??"Local operator request failed.");
  }
  return res;
}

/** Decode and resample an existing local recording; no new speech is synthesized. */
export async function toPcmWavBase64(recording:Blob):Promise<string>{
  if(recording.size===0||recording.size>8_000_000)throw new Error("Choose a nonempty local clip under 8 MB.");
  const audio=new AudioContext();
  try{
    const decoded=await audio.decodeAudioData(await recording.arrayBuffer());
    if(!decoded.length||decoded.duration>30)throw new Error("Use a clip of up to 30 seconds.");
    const resampled=new OfflineAudioContext(1,Math.max(1,Math.ceil(decoded.duration*16000)),16000);
    const source=resampled.createBufferSource();source.buffer=decoded;source.connect(resampled.destination);source.start();
    const samples=(await resampled.startRendering()).getChannelData(0);
    const buffer=new ArrayBuffer(44+samples.length*2),view=new DataView(buffer);
    const tag=(offset:number,text:string)=>{for(let i=0;i<text.length;i++)view.setUint8(offset+i,text.charCodeAt(i));};
    tag(0,"RIFF");view.setUint32(4,buffer.byteLength-8,true);tag(8,"WAVE");tag(12,"fmt ");
    view.setUint32(16,16,true);view.setUint16(20,1,true);view.setUint16(22,1,true);view.setUint32(24,16000,true);
    view.setUint32(28,32000,true);view.setUint16(32,2,true);view.setUint16(34,16,true);tag(36,"data");view.setUint32(40,samples.length*2,true);
    for(let i=0;i<samples.length;i++){const x=Math.max(-1,Math.min(1,samples[i]!));view.setInt16(44+i*2,x<0?x*0x8000:x*0x7fff,true);}
    const bytes=new Uint8Array(buffer);let binary="";
    for(let i=0;i<bytes.length;i+=8192)binary+=String.fromCharCode(...bytes.subarray(i,i+8192));
    return btoa(binary);
  }finally{await audio.close().catch(()=>undefined);}
}
