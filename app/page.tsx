"use client";

import { useEffect, useRef, useState, type ChangeEvent } from "react";
import Teach from "./components/Teach";
import Debug from "./components/Debug";
import Learn from "./components/Learn";
import { downloadText, type Mode } from "./components/common";
import { diffGraphs, validateGraph } from "../src/graph";
import {createProject,editCue,editTranslation,exportDraft,exportRelease,importDraft,publish,reportStuck,restoreProject,reviewDraft,type Project} from "../src/project";

const key="skill-compiler:studio:v1";

export default function Home() {
  const [project,setProject]=useState<Project>(()=>createProject());
  const [loaded,setLoaded]=useState(false);
  const [mode,setMode]=useState<Mode>("Teach");
  const [selected,setSelected]=useState("tuck");
  const [version,setVersion]=useState(0);
  const [notice,setNotice]=useState("");
  const [confirmReset,setConfirmReset]=useState(false);
  // A replacement or stage exit invalidates work started for the previous studio.
  const epoch=useRef(0);
  const [studioEpoch,setStudioEpoch]=useState(0);
  useEffect(()=>{
    try {
      const saved=localStorage.getItem(key);
      if(saved) {
        const p=restoreProject(saved);
        setProject(p);
        setVersion(p.releases.at(-1)?.version??0);
      }
    } catch { setNotice("The saved project could not be restored; a synthetic draft is loaded."); }
    setLoaded(true);
  },[]);
  useEffect(()=>{
    if(loaded) {
      try {localStorage.setItem(key,JSON.stringify(project));}
      catch {setNotice("Local browser storage is unavailable; export your draft before leaving.");}
    }
  },[project,loaded]);
  const issues=validateGraph(project.draft);
  const node=project.draft.nodes.find(n=>n.id===selected)??project.draft.nodes[0];
  const latest=project.releases.at(-1);
  const previous=project.releases.at(-2);
  const diff=latest&&previous?diffGraphs(previous.graph,latest.graph):null;
  function change(transform:(p:Project)=>Project,message:string) {
    try { const updated=transform(project);invalidateStudio();setProject(updated);setNotice(message);return true; }
    catch(e){setNotice(e instanceof Error?e.message:"Unable to make this change.");return false;}
  }
  function invalidateStudio(){setStudioEpoch(++epoch.current);}
  function navigate(stage:Mode){if(stage!==mode){invalidateStudio();setMode(stage);}}
  function replaceStudio(p:Project,selectedId:string,message:string){
    invalidateStudio();setProject(p);setVersion(0);setSelected(selectedId);setMode("Teach");setNotice(message);setConfirmReset(false);
  }
  function openDebug(id?:string){if(id)setSelected(id);navigate("Debug");}
  function openLearn(v:number){setVersion(v);navigate("Learn");}
  function acceptOperatorDraft(payload:unknown){
    if(epoch.current!==studioEpoch)return false;
    if(project.releases.length>0&&!window.confirm("Replace this local studio with a new unreviewed draft? Export your history first if needed."))return false;
    try{const p=importDraft(JSON.stringify(payload));replaceStudio(p,p.draft.nodes[0]?.id??"","Sarvam proposal imported as an unreviewed draft.");return true;}catch(e){setNotice(e instanceof Error?e.message:"Invalid draft.");return false;}
  }
  async function loadFile(e:ChangeEvent<HTMLInputElement>){
    const file=e.target.files?.[0];e.target.value="";
    if(!file)return;
    if(file.size>4_000_000){setNotice("Choose a JSON file under 4 MB.");return;}
    const importEpoch=epoch.current;
    try {
      if(project.releases.length>0&&!window.confirm("Importing replaces this studio. Export existing releases first if needed."))return;
      const p=importDraft(await file.text());
      if(importEpoch!==epoch.current)return;
      replaceStudio(p,p.draft.nodes[0]?.id??"","Imported as an unreviewed draft. Local review is required.");
    } catch(e){if(importEpoch===epoch.current)setNotice(e instanceof Error?e.message:"Invalid import.");}
  }
  return <main className="studio">
    <header className="masthead">
      <div><p className="eyebrow brand">SKILL COMPILER / STUDIO 01</p><h1>Compile human expertise.</h1><p className="subtitle">Debug it. Pass it on.</p></div>
      <div className="badge">LOCAL STUDIO<br/><small>Research prototype</small></div>
    </header>
    <section className="project-bar">
      <div><span className="eyebrow">Working lesson</span><h2>{project.draft.title||"Untitled lesson"}</h2><p className="field-note">{issues.length} graph {issues.length===1?"diagnostic":"diagnostics"} · {project.releases.length} releases</p></div>
      <div className="project-actions"><label className="btn secondary file-button">Import JSON<input type="file" accept=".json,application/json" onChange={loadFile}/></label><button className="btn secondary" onClick={()=>downloadText(exportDraft(project),"skill-draft.json")}>Export draft</button><button className="text-button" onClick={()=>setConfirmReset(!confirmReset)}>Clear project</button></div>
    </section>
    {confirmReset&&<div className="notice" role="alert">Discard local history, unsent input and recordings, and restore the synthetic sample? <button className="btn secondary" onClick={()=>replaceStudio(createProject(),"tuck","Local project cleared.")}>Confirm reset</button><button className="btn secondary" onClick={()=>setConfirmReset(false)}>Cancel</button></div>}
    <nav className="tabs" aria-label="Studio stages">{(["Teach","Debug","Learn"] as Mode[]).map((stage,i)=><button key={stage} aria-current={mode===stage?"page":undefined} onClick={()=>{navigate(stage);if(stage==="Learn"&&!version)setVersion(latest?.version??0);}} className={mode===stage?"active":""}><span>0{i+1}</span> {stage}</button>)}</nav>
    {notice&&<p role="status" className="notice">{notice}</p>}
    {mode==="Teach"&&<Teach key={studioEpoch} graph={project.draft} selected={node} issues={issues} onSelect={setSelected} onDebug={openDebug} onDraft={acceptOperatorDraft}/>}
    {mode==="Debug"&&<Debug project={project} selected={node} issues={issues} onSelect={setSelected} onSaveCue={(id,s,t)=>{change(p=>editCue(p,id,s,t),"Clarification saved. Review this revision again.");}} onSaveTranslation={(id,t)=>{change(p=>editTranslation(p,id,t),"Translation updated. Review this revision again.");}} onReview={kind=>{change(p=>reviewDraft(p,kind),"Local review recorded for this revision.");}} onPublish={()=>{if(change(p=>publish(p),"Reviewed release published.")){setVersion((latest?.version??0)+1);}}} onLearn={openLearn}/>}
    {mode==="Learn"&&<Learn project={project} version={version} onVersion={setVersion} onReport={(v,id,message)=>{change(p=>reportStuck(p,v,id,message),"Question saved against release v"+v+".");}} onDebug={openDebug} onExport={v=>downloadText(exportRelease(project,v),"skill-release-v"+v+".json")}/>}
    {diff&&<section className="panel version-diff"><p className="eyebrow">Version history</p><h2>v{previous!.version} → v{latest!.version}</h2><p>Changed: {diff.changed.join(", ")||"None"} · Added: {diff.added.join(", ")||"None"} · Removed: {diff.removed.join(", ")||"None"}</p></section>}
    <footer>Demonstration uses synthetic lesson data. Review is a local attestation, not proof of identity or skill completeness. Recording does not send data automatically.</footer>
  </main>;
}
