import { useContext, useEffect, useRef, useState } from "react";
import Recorder from "./Recorder";
import { AgentStage, Rail, Say, type OrbState } from "./Agent";
import { Arrow } from "./common";
import {localRequest,toPcmWavBase64,useLocalOperator} from "./local-client";

import {studioLanguages} from "../../src/languages";
type Props={onDraft:(payload:unknown)=>boolean;sample:boolean;line:string;debugLabel:string;onDebug:()=>void};
/** The Teach agent: says what it found, listens or reads, and proposes an unreviewed draft. */
export default function LiveCompiler({onDraft,sample,line,debugLabel,onDebug}:Props){
  const {status,refresh}=useLocalOperator();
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
    setNotice("Cancelled locally. Data already sent may still be processed by Sarvam.");
    void refresh();
  }
  async function compile(){
    if(!consent||!status.configured||request.current||busy)return;
    const controller=new AbortController();request.current=controller;
    const current=()=>request.current===controller&&!controller.signal.aborted;
    setBusy(true);setFailed(false);setConsent(false);setNotice("Compiling the source with Sarvam. This may take a moment.");
    // The button sits below the fold on small screens; bring the working agent back into view.
    orb?.current?.scrollIntoView({block:"center",behavior:matchMedia("(prefers-reduced-motion: reduce)").matches?"auto":"smooth"});
    try{
      const payload=input==="text"?{transcript}:{wavBase64:await toPcmWavBase64(clip!)};
      if(!current())return; // Cancellation during local conversion must prevent upload.
      const response=await localRequest("compile",{consent:true,sourceLanguage:source,targetLanguage:target,...payload},controller.signal);
      const draft=await response.json();
      if(!current())return;
      const accepted=onDraft(draft);
      if(current())setNotice(accepted?"Draft returned. Check that the steps are in the order you teach them, review the exact evidence and resolve any missing cues.":"Draft was not imported; the original project is unchanged.");
    }catch(e){if(current()){setFailed(true);setNotice(e instanceof Error?e.message:"Compilation failed.");}}
    finally{if(current()){request.current=null;setBusy(false);void refresh();}}
  }
  // The orb mirrors what is really happening: the microphone, a request in flight, or a failure.
  const state:OrbState=recording?"listening":busy?"thinking":failed?"error":"idle";
  const asking=status.configured&&sample;
  const said=recording?"I’m listening. Take your time."
    :busy?"Give me a moment. I am turning your words into steps."
    :failed?"That did not go through. Your lesson is unchanged."
    :asking?"Tell me how you do it, in your own language.":line;
  const debug=<button type="button" className={asking?"btn secondary":"btn primary"} onClick={onDebug}>{debugLabel} <Arrow/></button>;
  return <><Say state={state} line={said} pipeline={busy?(input==="audio"?["transcribe","map","translate"]:["map","translate"]):undefined}/><Rail>
    {!asking&&debug}
    <section className={status.configured?"composer live":"composer"} aria-labelledby="compiler-heading">
      <header className="composer-head"><div><p className="eyebrow">Sarvam compiler</p><h2 id="compiler-heading">Compile your own explanation</h2></div><span className="lang-chip">{status.configured?(status.hosted?"Live demo ready":"Local operator ready"):"Offline demo"}</span></header>
      {!status.configured?<><p className="field-note">This public studio runs the synthetic lesson locally and never exposes a shared API key. Use synthetic or non-sensitive practice data here; use the private local operator for real lessons. To compile your own explanation with Sarvam, run the private local operator using the repository setup instructions. You can also import a draft JSON.</p><a className="text-button" href="https://github.com/Abm32/skill-compiler#run-locally">Local operator setup</a>{status.available&&<p className="field-note">{status.hosted?"Live compilation is switched off on this deployment right now.":"Restart the local operator with SARVAM_API_KEY configured in your terminal."}</p>}</>:<>
        <div className="comparison-columns"><label className="field">Teacher language<select disabled={busy} value={source} onChange={e=>{setSource(e.target.value);setConsent(false);}}>{studioLanguages.map(({code,name,native})=><option key={code} value={code}>{name}{native!==name?" · "+native:""}</option>)}</select></label>
        <label className="field">Learner language<select disabled={busy} value={target} onChange={e=>{setTarget(e.target.value);setConsent(false);}}>{studioLanguages.map(({code,name,native})=><option key={code} value={code}>{name}{native!==name?" · "+native:""}</option>)}</select></label></div>
        <div className="segmented"><button type="button" disabled={busy} aria-pressed={input==="text"} onClick={()=>{setInput("text");setConsent(false);}}>Typed transcript</button><button type="button" disabled={busy} aria-pressed={input==="audio"} onClick={()=>{setInput("audio");setConsent(false);}}>Recorded clip</button></div>
      </>}
      <div hidden={status.configured&&input!=="audio"}><Recorder open={status.configured} disabled={busy} onClip={value=>{setClip(value);setConsent(false);}} onRecording={setRecording} onLevel={level=>orb?.current?.style.setProperty("--level",level.toFixed(2))}/></div>
      {status.configured&&<>
        {input==="text"?<label className="field">Original explanation<textarea disabled={busy} data-testid="live-transcript" maxLength={4000} rows={5} value={transcript} onChange={e=>{setTranscript(e.target.value);setConsent(false);}}/></label>:<div><p className="field-note">{clip?"Local clip selected.":"Record a clip above or choose a local audio file."}</p><label className="field">Choose local recording<input disabled={busy} type="file" accept="audio/*" onChange={e=>{setClip(e.target.files?.[0]??null);setConsent(false);}}/></label></div>}
        <label className="consent"><input disabled={busy} type="checkbox" checked={consent} onChange={e=>setConsent(e.target.checked)}/>I have permission to send this transcript or recording to Sarvam for this compilation, and understand it is cloud-processed.</label>
        <div className="button-row"><button type="button" className={asking?"btn primary":"btn secondary"} data-testid="compile-live" disabled={busy||!consent||compilesLeft<1||(input==="text"?!transcript.trim():!clip)} onClick={()=>void compile()}>{busy?"Compiling…":"Compile with Sarvam"}</button>
        {busy&&<button type="button" className="btn secondary" onClick={cancel}>Cancel compilation</button>}</div>
        <p className="field-note" role="status">{notice}</p>
        <p className="field-note">{status.hosted?(compilesLeft<1?"The shared demo budget is used up for now. Try again tomorrow, or run the private local studio from the repository.":"This shared demo has a small daily budget for each visitor and for everyone together. Use invented or non-sensitive practice material here."):`A maximum of ${status.remaining} local requests remain in this session.`} Only the explanation you explicitly approve is sent to Sarvam{status.hosted?", through this site’s server":""}. The resulting proposed graph is not automatically approved.</p>
      </>}
    </section>
    {asking&&debug}
  </Rail></>;
}
