import { useState } from "react";
import Recorder from "./Recorder";
import {localRequest,toPcmWavBase64,useLocalOperator} from "./local-client";

const languages=[["ml-IN","Malayalam"],["en-IN","English"],["ta-IN","Tamil"],["hi-IN","Hindi"]];
export default function LiveCompiler({onDraft}:{onDraft:(payload:unknown)=>boolean}){
  const {status,refresh}=useLocalOperator();
  const [source,setSource]=useState("ml-IN"),[target,setTarget]=useState("en-IN");
  const [input,setInput]=useState<"text"|"audio">("text");
  const [transcript,setTranscript]=useState("");
  const [clip,setClip]=useState<Blob|null>(null);
  const [consent,setConsent]=useState(false);
  const [busy,setBusy]=useState(false);
  const [notice,setNotice]=useState("");
  async function compile(){
    if(!consent||!status.configured||busy)return;
    setBusy(true);setNotice("Compiling the source with Sarvam. This may take a moment.");
    try{
      const payload=input==="text"?{transcript}:{wavBase64:await toPcmWavBase64(clip!)};
      const response=await localRequest("compile",{consent:true,sourceLanguage:source,targetLanguage:target,...payload});
      const accepted=onDraft(await response.json());
      setNotice(accepted?"Draft returned. Review its exact evidence and resolve any missing cues.":"Draft was not imported; the original project is unchanged.");
      setConsent(false);
    }catch(e){setNotice(e instanceof Error?e.message:"Compilation failed.");}
    finally{setBusy(false);void refresh();}
  }
  return <><Recorder onClip={value=>{setClip(value);setConsent(false);}}/>
    <section className="panel local-compiler">
      <header className="panel-head"><div><p className="eyebrow">Sarvam compiler</p><h2>Compile your own explanation</h2></div><span className="lang-chip">{status.configured?"Local operator ready":"Offline demo"}</span></header>
      {!status.configured?<><p className="field-note">This public studio runs the synthetic lesson locally and never exposes a shared API key. Use synthetic or non-sensitive practice data here; use the private local operator for real lessons. To compile your own explanation with Sarvam, run the private local operator using the repository setup instructions. You can also import a draft JSON.</p><a className="text-button" href="https://github.com/Abm32/skill-compiler#run-locally">Local operator setup</a>{status.available&&<p className="field-note">Restart the local operator with SARVAM_API_KEY configured in your terminal.</p>}</>:<>
        <p className="field-note">A maximum of {status.remaining} local requests remain in this session. Only the explanation you explicitly approve is sent to Sarvam. The resulting proposed graph is not automatically approved.</p>
        <div className="comparison-columns"><label className="field">Teacher language<select value={source} onChange={e=>{setSource(e.target.value);setConsent(false);}}>{languages.map(([code,name])=><option key={code} value={code}>{name}</option>)}</select></label>
        <label className="field">Learner language<select value={target} onChange={e=>{setTarget(e.target.value);setConsent(false);}}>{languages.map(([code,name])=><option key={code} value={code}>{name}</option>)}</select></label></div>
        <div className="button-row"><button type="button" className="btn secondary" aria-pressed={input==="text"} onClick={()=>{setInput("text");setConsent(false);}}>Typed transcript</button><button type="button" className="btn secondary" aria-pressed={input==="audio"} onClick={()=>{setInput("audio");setConsent(false);}}>Recorded clip</button></div>
        {input==="text"?<label className="field">Original explanation<textarea data-testid="live-transcript" maxLength={4000} rows={5} value={transcript} onChange={e=>{setTranscript(e.target.value);setConsent(false);}}/></label>:<div><p className="field-note">{clip?"Local clip selected.":"Record a clip above or choose a local audio file."}</p><label className="field">Choose local recording<input type="file" accept="audio/*" onChange={e=>{setClip(e.target.files?.[0]??null);setConsent(false);}}/></label></div>}
        <label className="consent"><input type="checkbox" checked={consent} onChange={e=>setConsent(e.target.checked)}/>I have permission to send this transcript or recording to Sarvam for this compilation, and understand it is cloud-processed.</label>
        <button type="button" className="btn primary" data-testid="compile-live" disabled={busy||!consent||status.remaining<1||(input==="text"?!transcript.trim():!clip)} onClick={()=>void compile()}>{busy?"Compiling…":"Compile with Sarvam"}</button>
        <p className="field-note" role="status">{notice}</p>
      </>}
    </section></>;
}
