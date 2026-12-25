"use client";

import { useEffect, useRef, useState, type ChangeEvent } from "react";
import Teach from "./components/Teach";
import Debug from "./components/Debug";
import Learn from "./components/Learn";
import { Arrow, downloadText, languageName, type Mode } from "./components/common";
import { diffGraphs, validateGraph } from "../src/graph";
import { htmlLanguageTag, isStudioLanguage, studioLanguages, type StudioLanguage } from "../src/languages";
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
  const [practiceLanguage,setPracticeLanguage]=useState<StudioLanguage>("en-IN");
  const [confirmPractice,setConfirmPractice]=useState(false);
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
    invalidateStudio();setProject(p);setVersion(0);setSelected(selectedId);setMode("Teach");setNotice(message);setConfirmReset(false);setConfirmPractice(false);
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
      <div className="brand-lockup">
        <span className="brand-icon" aria-hidden="true"><svg viewBox="0 0 32 32" fill="none"><path d="M8 8h16M8 8v16M24 8v16M8 24h16" stroke="currentColor" strokeWidth="2" strokeLinecap="round"/><circle cx="8" cy="8" r="3.7" fill="currentColor"/><circle cx="24" cy="8" r="3.7" fill="currentColor"/><circle cx="8" cy="24" r="3.7" fill="currentColor"/><circle cx="24" cy="24" r="3.7" fill="currentColor"/></svg></span>
        <div><p className="wordmark">Skill Compiler<span>.</span></p><p className="brand-description">Knowledge, made teachable.</p></div>
      </div>
      <div className="header-meta"><span className="workspace-badge"><i/> Local workspace</span><a href="./labs.html" className="header-link">Skill Labs <Arrow/></a><a href="https://github.com/Abm32/skill-compiler" className="header-link">GitHub <Arrow/></a></div>
    </header>
    <section className="lesson-header" aria-label="Current lesson">
      <div className="lesson-identity">
        <p className="lesson-breadcrumb"><span>Workspace</span><span aria-hidden="true">/</span> Lesson studio</p>
        <h1 lang={htmlLanguageTag(project.draft.targetLanguage)}>{project.draft.title||"Untitled lesson"}</h1>
        <p className="lesson-description">Compile human expertise. Capture the source, repair missing cues, and release a reviewed lesson.</p>
        <div className="project-status">
          <span className="language-pair">{languageName(project.draft.sourceLanguage)} <Arrow/> {languageName(project.draft.targetLanguage)}</span>
          <span className={issues.length?"status-pill needs-check":"status-pill clear-check"}><i/>{issues.length ? `${issues.length} ${issues.length===1?"diagnostic":"diagnostics"}` : "No structural findings"}</span>
          <span className="status-pill">{project.releases.length} {project.releases.length===1?"release":"releases"}</span>
        </div>
      </div>
      <div className="project-actions"><label className="btn secondary file-button">Import JSON<input type="file" accept=".json,application/json" onChange={loadFile}/></label><button className="btn secondary" onClick={()=>downloadText(exportDraft(project),"skill-draft.json")}>Export draft</button><button className="text-button" onClick={()=>{setConfirmReset(!confirmReset);setConfirmPractice(false);}}>Clear project</button>
        <div className="practice-switcher">
          <label htmlFor="practice-language">New synthetic practice</label>
          <select id="practice-language" value={practiceLanguage} onChange={e=>{if(isStudioLanguage(e.target.value)){setPracticeLanguage(e.target.value);setConfirmPractice(false);}}}>
            {studioLanguages.map(({code,name,native})=><option key={code} value={code}>{name}{native!==name?" · "+native:""}</option>)}
          </select>
          <button className="btn secondary" onClick={()=>{setConfirmPractice(true);setConfirmReset(false);}}>Load sample</button>
        </div>
      </div>
    </section>
    {confirmReset&&<div className="notice" role="alert">Discard local history, unsent input and recordings, and restore the synthetic sample? <button className="btn secondary" onClick={()=>replaceStudio(createProject(),"tuck","Local project cleared.")}>Confirm reset</button><button className="btn secondary" onClick={()=>setConfirmReset(false)}>Cancel</button></div>}
    {confirmPractice&&<div className="notice" role="alert">Replace this local project, including releases, unsent input and recordings, with a new {languageName(practiceLanguage)} synthetic practice sample? Export your current work first if needed. Sample translations are not independently language-reviewed. <button className="btn secondary" onClick={()=>replaceStudio(createProject(practiceLanguage),"tuck","Synthetic practice loaded. The learner translation needs local review.")}>Confirm new sample</button><button className="btn secondary" onClick={()=>setConfirmPractice(false)}>Cancel</button></div>}
    <nav className="tabs" aria-label="Studio stages">
      {([
        {stage:"Teach",detail:"Capture and map the source"},
        {stage:"Debug",detail:"Repair and review the draft"},
        {stage:"Learn",detail:"Follow a reviewed release"},
      ] as {stage:Mode;detail:string}[]).map(({stage,detail},i)=><button key={stage} aria-label={`0${i+1} ${stage}`} aria-current={mode===stage?"page":undefined} onClick={()=>{navigate(stage);if(stage==="Learn"&&!version)setVersion(latest?.version??0);}} className={mode===stage?"active":""}>
        <span className="stage-index">0{i+1}</span><span className="stage-copy"><strong>{stage}</strong><small>{detail}</small></span><span className="stage-arrow" aria-hidden="true">→</span>
      </button>)}
    </nav>
    {notice&&<p role="status" className="notice">{notice}</p>}
    {mode==="Teach"&&<Teach key={studioEpoch} graph={project.draft} selected={node} issues={issues} onSelect={setSelected} onDebug={openDebug} onDraft={acceptOperatorDraft}/>}
    {mode==="Debug"&&<Debug project={project} selected={node} issues={issues} onSelect={setSelected} onSaveCue={(id,s,t)=>{change(p=>editCue(p,id,s,t),"Clarification saved. Review this revision again.");}} onSaveTranslation={(id,t)=>{change(p=>editTranslation(p,id,t),"Translation updated. Review this revision again.");}} onReview={kind=>{change(p=>reviewDraft(p,kind),"Local review recorded for this revision.");}} onPublish={()=>{if(change(p=>publish(p),"Reviewed release published.")){setVersion((latest?.version??0)+1);}}} onLearn={openLearn}/>}
    {mode==="Learn"&&<Learn project={project} version={version} onVersion={setVersion} onReport={(v,id,message)=>{change(p=>reportStuck(p,v,id,message),"Question saved against release v"+v+".");}} onDebug={openDebug} onExport={v=>downloadText(exportRelease(project,v),"skill-release-v"+v+".json")}/>}
    {diff&&<section className="panel version-diff"><p className="eyebrow">Version history</p><h2>v{previous!.version} → v{latest!.version}</h2><p>Changed: {diff.changed.join(", ")||"None"} · Added: {diff.added.join(", ")||"None"} · Removed: {diff.removed.join(", ")||"None"}</p></section>}
    <footer><strong>Skill Compiler · Research prototype</strong><p>Sample data is synthetic. Review is a local attestation, not proof of identity or skill completeness. Recording does not send data automatically.</p></footer>
  </main>;
}
