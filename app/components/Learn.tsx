import { useState } from "react";
import { exportRelease, type Project } from "../../src/project";
import SpokenGuidance from "./SpokenGuidance";
import { Arrow, languageName, stepName } from "./common";

type Props = {project:Project;version:number;onVersion:(version:number)=>void;onReport:(version:number,nodeId:string,message:string)=>void;onDebug:(id:string)=>void;onExport:(version:number)=>void};
function Session({release,releasePayload,onReport,onDebug}: {release:Project["releases"][number];releasePayload:unknown;onReport:Props["onReport"];onDebug:Props["onDebug"]}) {
  const {graph,version}=release;
  const start=graph.nodes.find(n=>n.kind==="start")?.id??"";
  const [path,setPath]=useState([start]);
  const [note,setNote]=useState("");
  const step=graph.nodes.find(n=>n.id===path.at(-1));
  if(!step) return <p role="alert">This release has no start step.</p>;
  const edges=graph.edges.filter(e=>e.from===step.id);
  return <div className="workspace-grid">
    <section className="panel learning-card">
      <p className="eyebrow">Release v{version} · {languageName(graph.targetLanguage)}</p>
      <span className="lang-chip">{step.kind==="finish"?"Finish checkpoint":`Step ${path.length}`}</span>
      <h2>{stepName(step.id)}</h2>
      <p className="instruction-preview" lang={graph.targetLanguage}>{step.translation}</p>
      {step.cue&&<div className="cue-box"><p className="eyebrow">Look for this cue</p><p lang={graph.targetLanguage}>{step.cue}</p></div>}
      <SpokenGuidance key={step.id} release={releasePayload} nodeId={step.id}/>
      <div className="button-row">
        {path.length>1&&<button type="button" className="btn secondary" onClick={()=>{setPath(path.slice(0,-1));setNote("");}}><Arrow back/> Back</button>}
        {edges.map(e=><button type="button" className="btn primary" key={e.to} onClick={()=>{setPath([...path,e.to]);setNote("");}}>{e.label||"Next step"} <Arrow/></button>)}
        {step.kind==="finish"&&<button className="btn secondary" type="button" onClick={()=>{setPath([start]);setNote("");}}>Start again</button>}
      </div>
      {step.kind==="finish"&&<p className="field-note">You reached the final instruction. Confirm the physical result yourself; navigation is not proof of success.</p>}
    </section>
    <aside className="panel-stack">
      <section className="panel">
        <p className="eyebrow">Learner feedback</p><h2>Stuck here?</h2><p className="field-note">Your question stays attached to this exact release and step.</p>
        <form onSubmit={e=>{e.preventDefault();onReport(version,step.id,note);setNote("");}}>
          <label className="field">What was unclear?<textarea data-testid="stuck-note" rows={3} maxLength={500} value={note} onChange={e=>setNote(e.target.value)} required/></label>
          <button type="submit" className="btn secondary" disabled={!note.trim()}>Send to teacher</button>
        </form>
        <button type="button" className="text-button" onClick={()=>onDebug(step.id)}>Inspect this step in Debug <Arrow/></button>
      </section>
      <section className="panel"><p className="eyebrow">Your path</p><ol className="path-list">{path.map((id,i)=><li key={i}>{stepName(id)}</li>)}</ol></section>
    </aside>
  </div>;
}
export default function Learn({project,version,onVersion,onReport,onDebug,onExport}:Props) {
  const release=project.releases.find(r=>r.version===version);
  if(!release) return <section className="panel"><h2>No reviewed release yet</h2><p>Go to Debug, repair missing cues and review both languages before publication.</p><button className="btn primary" onClick={()=>onDebug(project.draft.nodes[0]?.id??"")}>Open Debug <Arrow/></button></section>;
  return <><div className="learn-controls"><label>Release <select value={version} onChange={e=>onVersion(Number(e.target.value))}>{project.releases.map(r=><option key={r.version} value={r.version}>v{r.version}</option>)}</select></label><button className="btn secondary" onClick={()=>onExport(version)}>Export reviewed release</button></div><Session key={version} release={release} releasePayload={JSON.parse(exportRelease(project,version))} onReport={onReport} onDebug={onDebug}/></>;
}
