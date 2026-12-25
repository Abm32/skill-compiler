import {useEffect,useRef,useState} from "react";
import {localRequest,useLocalOperator} from "./local-client";
type Voice="idle"|"thinking"|"speaking";
export default function SpokenGuidance({release,nodeId,onVoice}:{release:unknown;nodeId:string;onVoice?:(voice:Voice)=>void}){
  const {status,refresh}=useLocalOperator();
  const [consent,setConsent]=useState(false),[busy,setBusy]=useState(false),[url,setUrl]=useState(""),[notice,setNotice]=useState("");
  const active=useRef(true),objectUrl=useRef("");
  useEffect(()=>{active.current=true;return()=>{active.current=false;onVoice?.("idle");if(objectUrl.current)URL.revokeObjectURL(objectUrl.current);};},[]);
  if(!status.configured)return null;
  async function speak(){
    if(!consent||busy)return;
    setBusy(true);onVoice?.("thinking");setNotice("Requesting spoken guidance from Sarvam.");
    try{
      const response=await localRequest("speak",{consent:true,release,nodeId});
      const blob=await response.blob();
      if(!active.current)return;
      if(objectUrl.current)URL.revokeObjectURL(objectUrl.current);
      objectUrl.current=URL.createObjectURL(blob);setUrl(objectUrl.current);setConsent(false);setNotice("Audio ready. Compare what you hear with the reviewed text.");
    }catch(e){if(active.current)setNotice(e instanceof Error?e.message:"Speech request failed.");}
    finally{if(active.current){setBusy(false);onVoice?.("idle");void refresh();}}
  }
  return <section className="edit-section spoken"><p className="eyebrow">Optional spoken guidance</p>
    <label className="consent"><input type="checkbox" checked={consent} onChange={e=>setConsent(e.target.checked)}/>I agree to send this reviewed step and cue to Sarvam for speech generation.</label>
    <button type="button" className="btn secondary" disabled={!consent||busy||status.remaining<1} onClick={()=>void speak()}>{busy?"Generating…":"Generate spoken guidance"}</button>
    {url&&<audio controls src={url} aria-label="Sarvam spoken guidance" onPlay={()=>onVoice?.("speaking")} onPause={()=>onVoice?.("idle")} onEnded={()=>onVoice?.("idle")}/>}
    <p role="status" className="field-note">{notice}</p>
  </section>;
}
