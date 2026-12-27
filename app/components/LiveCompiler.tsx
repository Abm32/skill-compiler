import { useContext, useEffect, useRef, useState } from "react";
import Recorder from "./Recorder";
import { AgentStage, Rail, Say, type OrbState } from "./Agent";
import { Arrow, Icon } from "./common";
import {localRequest,toPcmWavBase64,type LocalStatus} from "./local-client";

import {studioLanguages} from "../../src/languages";
export type Operator={status:LocalStatus;refresh:()=>Promise<void>};
/** `start` is the opening screen of a studio that can make lessons: the teacher's own lesson takes the room. */
type Props={onDraft:(payload:unknown)=>boolean;start:boolean;operator:Operator;line:string;debugLabel:string;onDebug:()=>void};
/** The Teach agent: says what it found, listens or reads, and brings back a draft lesson for the teacher to check. */
export default function LiveCompiler({onDraft,start,operator:{status,refresh},line,debugLabel,onDebug}:Props){
  const compilesLeft=status.compiles??status.remaining;
  const [source,setSource]=useState("ml-IN"),[target,setTarget]=useState("en-IN");
  const [input,setInput]=useState<"text"|"audio">("text");
  const [transcript,setTranscript]=useState("");
  const [clip,setClip]=useState<Blob|null>(null);
  const [consent,setConsent]=useState(false);
  const [busy,setBusy]=useState(false);
  const [notice,setNotice]=useState("");
  const [recording,setRecording]=useState(false);
  const [failed,setFailed]=useState(false);
  const orb=useContext(AgentStage)?.orb;
  const request=useRef<AbortController|null>(null);
  useEffect(()=>()=>{request.current?.abort();request.current=null;},[]);
  function cancel(){
    request.current?.abort();request.current=null;
    setBusy(false);setConsent(false);
    setNotice("Stopped. What was already sent may still be processed by Sarvam.");
    void refresh();
  }
  async function compile(){
    if(!consent||!status.configured||request.current||busy)return;
    const controller=new AbortController();request.current=controller;
    const current=()=>request.current===controller&&!controller.signal.aborted;
    setBusy(true);setFailed(false);setConsent(false);setNotice("Sarvam is making your lesson. This may take a moment.");
    // The button sits below the fold on small screens; bring the working agent back into view.
    orb?.current?.scrollIntoView({block:"center",behavior:matchMedia("(prefers-reduced-motion: reduce)").matches?"auto":"smooth"});
    try{
      const payload=input==="text"?{transcript}:{wavBase64:await toPcmWavBase64(clip!)};
      if(!current())return; // Cancellation during local conversion must prevent upload.
      const response=await localRequest("compile",{consent:true,sourceLanguage:source,targetLanguage:target,...payload},controller.signal);
      const draft=await response.json();
      if(!current())return;
      // A lesson that is taken in replaces this whole stage, so the page says so; only a refusal is reported here.
      if(!onDraft(draft)&&current())setNotice("The new lesson was not taken in. Your lesson is unchanged.");
    }catch(e){if(current()){setFailed(true);setNotice(e instanceof Error?e.message:"The lesson could not be made.");}}
    finally{if(current()){request.current=null;setBusy(false);void refresh();}}
  }
  // The orb mirrors what is really happening: the microphone, a request in flight, or a failure.
  const state:OrbState=recording?"listening":busy?"thinking":failed?"error":"idle";
  const said=recording?"I’m listening. Take your time."
    :busy?"Give me a moment. I am turning your words into steps."
    :failed?"That did not go through. Your lesson is unchanged."
    :start?"Tell me how you do it, in your own language.":line;
  const debug=<button type="button" className="btn primary" onClick={onDebug}>{debugLabel} <Arrow/></button>;
  const languages=studioLanguages.map(({code,name,native})=><option key={code} value={code}>{name}{native!==name?" · "+native:""}</option>);
  // While a live studio's first answer is on its way the form is already shown; nothing can be sent until it arrives.
  const form=<section className={start?"composer live hero":status.configured?"composer live":"composer"} aria-labelledby="compiler-heading">
      <header className="composer-head"><div><p className="eyebrow">Your own lesson</p><h2 id="compiler-heading">Make a lesson from your words</h2></div>{!status.configured&&!start&&<span className="lang-chip">Sample only</span>}</header>
      {!status.configured&&!start?<>
        <p className="field-note">{status.hosted?"Making new lessons is switched off here right now. You can still try the sample lesson."
          :status.available?"Restart the local studio with SARVAM_API_KEY set in your terminal."
          :"This copy has only the sample lesson. To make a lesson from your own words, open the online version."}</p>
        {!status.available&&<a className="text-button" href="https://skill-compiler.vercel.app">Open the online version <Arrow/></a>}
      </>:<>
        <div className="comparison-columns"><label className="field">I speak<select disabled={busy} value={source} onChange={e=>{setSource(e.target.value);setConsent(false);}}>{languages}</select></label>
        <label className="field">The learner reads<select disabled={busy} value={target} onChange={e=>{setTarget(e.target.value);setConsent(false);}}>{languages}</select></label></div>
        <div className="segmented"><button type="button" disabled={busy} aria-pressed={input==="text"} onClick={()=>{setInput("text");setConsent(false);}}>Type it</button><button type="button" disabled={busy} aria-pressed={input==="audio"} onClick={()=>{setInput("audio");setConsent(false);}}><Icon name="mic"/>Say it</button></div>
        {input==="text"?<label className="field">How do you do it? Tell every step, in order.<textarea disabled={busy} data-testid="live-transcript" maxLength={4000} rows={5} value={transcript} onChange={e=>{setTranscript(e.target.value);setConsent(false);}}/></label>
          :<div><Recorder disabled={busy} onClip={value=>{setClip(value);setConsent(false);}} onRecording={setRecording} onLevel={level=>orb?.current?.style.setProperty("--level",level.toFixed(2))}/>
            <label className="field">Or pick a sound file{clip?" (one is ready)":""}<input disabled={busy} type="file" accept="audio/*" onChange={e=>{setClip(e.target.files?.[0]??null);setConsent(false);}}/></label></div>}
        <label className="consent"><input disabled={busy} type="checkbox" checked={consent} onChange={e=>setConsent(e.target.checked)}/>I allow these words or this recording to be sent to Sarvam, an online service, to make this lesson.</label>
        <div className="button-row"><button type="button" className={start?"btn primary":"btn secondary"} data-testid="compile-live" disabled={busy||!status.configured||!consent||compilesLeft<1||(input==="text"?!transcript.trim():!clip)} onClick={()=>void compile()}>{busy?"Making your lesson…":"Make my lesson"}</button>
        {busy&&<button type="button" className="btn secondary" onClick={cancel}>Stop</button>}</div>
        <p className="field-note" role="status">{notice}</p>
        {status.configured&&<p className="field-note">{status.hosted?(compilesLeft<1?"Today’s free lessons are used up. Please try again tomorrow."
          :"This free demo can make only a few lessons a day. Use made-up or everyday material, nothing private.")
          :`You can make ${status.remaining} more ${status.remaining===1?"request":"requests"} in this session.`} Only what you allow is sent to Sarvam{status.hosted?", through this site":""}. What comes back is a draft until you have checked it.</p>}
      </>}
    </section>;
  return <><Say state={state} line={said} pipeline={busy?(input==="audio"?["listen","steps","translate"]:["steps","translate"]):undefined}/>
    {start?form:<Rail>{debug}{form}</Rail>}</>;
}
