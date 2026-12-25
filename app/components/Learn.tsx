import { htmlLanguageTag } from "../../src/languages";
import { useRef, useState, type ReactNode } from "react";
import { exportRelease, maxReportChars, type Project } from "../../src/project";
import SpokenGuidance from "./SpokenGuidance";
import VoiceCheckin from "./VoiceCheckin";
import { useLocalOperator } from "./local-client";
import { Say, type OrbState } from "./Agent";
import { Arrow, Icon, languageName, stepName } from "./common";

type Props = {project:Project;version:number;onVersion:(version:number)=>void;onReport:(version:number,nodeId:string,message:string)=>void;onDebug:(id:string)=>void;onExport:(version:number)=>void};
function Session({release,releasePayload,controls,onReport,onDebug}: {release:Project["releases"][number];releasePayload:unknown;controls:ReactNode;onReport:Props["onReport"];onDebug:Props["onDebug"]}) {
  const {graph,version}=release;
  const start=graph.nodes.find(n=>n.kind==="start")?.id??"";
  const [path,setPath]=useState([start]);
  const [note,setNote]=useState("");
  // Spoken guidance reports a real request in flight and real audio playback.
  const [voice,setVoice]=useState<"idle"|"thinking"|"speaking">("idle");
  // A voice check-in reports its real session state: connecting, listening, speaking, or a failure.
  const [talk,setTalk]=useState<{state:OrbState;line?:string}|null>(null);
  const {status}=useLocalOperator();
  const noteField=useRef<HTMLTextAreaElement>(null);
  const step=graph.nodes.find(n=>n.id===path.at(-1));
  if(!step) return <><Say state="error" line="This release cannot be followed. Open Debug to repair it."/><div className="surface learn-surface">{controls}<p role="alert">This release has no start step.</p></div></>;
  const edges=graph.edges.filter(e=>e.from===step.id);
  const state:OrbState=talk?.state??(voice!=="idle"?voice:step.kind==="finish"?"done":"idle");
  const line=talk?.line??(voice==="thinking"?"One moment. I am preparing this step as speech."
    :voice==="speaking"?"Listen, then compare what you hear with the text."
    :step.kind==="start"?"Let’s begin. One step at a time."
    :step.kind==="choice"?"Look closely, then choose what you see."
    :step.kind==="finish"?"That is the last step. Check the result with your own hands."
    :step.cue?"Do this step, then look for the cue.":"Do this step. Tell me if anything is unclear.");
  return <>
    <Say state={state} line={line}/>
    <div className="surface learn-surface">
      {controls}
      <section className="panel learning-card">
        <div className="lesson-step-header"><span className="release-chip">Release v{version} · {languageName(graph.targetLanguage)}</span><span className="lang-chip">{step.kind==="finish"?"Finish checkpoint":`Step ${path.length}`}</span></div>
        {graph.nodes.length<=16&&<ol className="progress-dots" aria-hidden="true">{graph.nodes.map((n,i)=><li key={i} className={n.id===step.id?"current":path.includes(n.id)?"visited":""}/>)}</ol>}
        <div className="step-body" key={"body-"+step.id}>
          <p className="eyebrow lesson-kicker">Current instruction</p>
          <h2>{stepName(step.id)}</h2>
          <p className="instruction-preview" lang={htmlLanguageTag(graph.targetLanguage)}>{step.translation}</p>
          {step.cue&&<div className="cue-box"><p className="eyebrow">Observable cue</p><p lang={htmlLanguageTag(graph.targetLanguage)}>{step.cue}</p></div>}
        </div>
        <SpokenGuidance key={step.id} release={releasePayload} nodeId={step.id} onVoice={setVoice}/>
        <div className={"button-row lesson-navigation"+(step.kind==="choice"?" choice-navigation":"")}>
          {path.length>1&&<button type="button" className="btn secondary" onClick={()=>{setPath(path.slice(0,-1));setNote("");}}><Arrow back/> Back</button>}
          {edges.map(e=><button type="button" className="btn primary" key={e.to} lang={e.label ? htmlLanguageTag(graph.targetLanguage) : undefined} onClick={()=>{setPath([...path,e.to]);setNote("");}}>{e.label||"Next step"} <Arrow/></button>)}
          {step.kind==="finish"&&<button className="btn secondary" type="button" onClick={()=>{setPath([start]);setNote("");}}>Start again</button>}
        </div>
        {step.kind==="finish"&&<p className="field-note">You reached the final instruction. Confirm the physical result yourself; navigation is not proof of success.</p>}
      </section>
      <aside className="panel-stack learn-aside">
        <section className="panel quiet stuck-panel">
          <p className="eyebrow">Learner feedback</p><h2><Icon name="help"/>Stuck here?</h2><p className="field-note">Help the teacher improve this exact step. Your question stays attached to this release.</p>
          <form onSubmit={e=>{e.preventDefault();onReport(version,step.id,note);setNote("");}}>
            <label className="field">What was unclear?<textarea ref={noteField} data-testid="stuck-note" placeholder="What did you need to ask?" rows={3} maxLength={500} value={note} onChange={e=>setNote(e.target.value)} required/></label>
            <button type="submit" className="btn secondary" disabled={!note.trim()}>Send to teacher</button>
          </form>
          {/* Spoken words only ever land in the field above; the learner still sends them, or not. */}
          <VoiceCheckin key={step.id} availability={status.voiceCheckin??"offline"} onVoice={setTalk}
            onUse={words=>{setNote(typed=>((typed.trim()?typed.trim()+" ":"")+words).slice(0,maxReportChars));noteField.current?.focus();}}/>
          <button type="button" className="text-button" onClick={()=>onDebug(step.id)}>Inspect this step in Debug <Arrow/></button>
        </section>
        <details className="panel quiet disclosure path-fold"><summary>Your path · {path.length} {path.length===1?"step":"steps"} visited</summary><ol className="path-list">{path.map((id,i)=><li key={i} className={i===path.length-1?"current":""}>{stepName(id)}</li>)}</ol></details>
      </aside>
    </div>
  </>;
}
export default function Learn({project,version,onVersion,onReport,onDebug,onExport}:Props) {
  const release=project.releases.find(r=>r.version===version);
  if(!release) return <>
    <Say line="Nothing is released yet. I only teach what a person has reviewed."/>
    <div className="surface learn-surface"><section className="panel empty-release"><span className="locked-icon" aria-hidden="true"><Icon name="lock"/></span><p className="eyebrow">Release gate</p><h2>No reviewed release yet</h2><p>Go to Debug, repair missing cues and review both languages before publication.</p><button className="btn primary" onClick={()=>onDebug(project.draft.nodes[0]?.id??"")}>Open Debug <Arrow/></button></section></div>
  </>;
  const controls=<div className="learn-controls"><label>Release <select value={version} onChange={e=>onVersion(Number(e.target.value))}>{project.releases.map(r=><option key={r.version} value={r.version}>v{r.version}</option>)}</select></label><button className="btn secondary" onClick={()=>onExport(version)}>Export reviewed release</button></div>;
  return <Session key={version} release={release} releasePayload={JSON.parse(exportRelease(project,version))} controls={controls} onReport={onReport} onDebug={onDebug}/>;
}
