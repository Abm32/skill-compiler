"use client";

import { useEffect, useRef, useState, type ChangeEvent, type CSSProperties } from "react";
import Teach from "./components/Teach";
import Debug from "./components/Debug";
import Learn from "./components/Learn";
import { Header, Toast } from "./components/Shell";
import { Arrow, Icon, downloadText, languageName, morph, type Mode } from "./components/common";
import { diffGraphs, validateGraph } from "../src/graph";
import { htmlLanguageTag, isStudioLanguage, studioLanguages, type StudioLanguage } from "../src/languages";
import {createProject,editCue,editTranslation,exportDraft,exportRelease,importDraft,publish,reportStuck,restoreProject,reviewDraft,type Project} from "../src/project";

const key="skill-compiler:studio:v1";
const stages:{stage:Mode;detail:string}[]=[
  {stage:"Teach",detail:"Capture and map the source"},
  {stage:"Debug",detail:"Repair and review the draft"},
  {stage:"Learn",detail:"Follow a reviewed release"},
];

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
  // Work for the stage being left is invalidated at once; only the visible change waits for the view transition.
  function navigate(stage:Mode){if(stage!==mode){invalidateStudio();morph(()=>setMode(stage));}}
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
    <Header chip="Local workspace" onMenuClose={()=>{setConfirmReset(false);setConfirmPractice(false);}}
      nav={<nav className="stage-nav" aria-label="Studio stages" style={{"--i":stages.findIndex(s=>s.stage===mode)} as CSSProperties}>
        <span className="stage-thumb" aria-hidden="true"/>
        {stages.map(({stage,detail},i)=><button key={stage} type="button" title={detail} aria-label={`0${i+1} ${stage}`} aria-current={mode===stage?"page":undefined} onClick={()=>{navigate(stage);if(stage==="Learn"&&!version)setVersion(latest?.version??0);}} className={mode===stage?"active":""}>
          <span className="stage-index">0{i+1}</span>{stage}
        </button>)}
      </nav>}
      menu={close=><>
        <div className="menu-group">
          <p className="menu-label">This lesson</p>
          <label className="menu-item file-button"><Icon name="import"/>Import JSON<input type="file" accept=".json,application/json" onChange={e=>{close();void loadFile(e);}}/></label>
          <button type="button" className="menu-item" onClick={()=>{downloadText(exportDraft(project),"skill-draft.json");close();}}><Icon name="export"/>Export draft</button>
          <button type="button" className="menu-item" aria-expanded={confirmReset} onClick={()=>{setConfirmReset(!confirmReset);setConfirmPractice(false);}}><Icon name="reset"/>Clear project</button>
          {confirmReset&&<div className="confirm" role="alert"><p>Discard local history, unsent input and recordings, and restore the synthetic sample? </p><div className="button-row"><button type="button" className="btn danger" onClick={()=>{replaceStudio(createProject(),"tuck","Local project cleared.");close();}}>Confirm reset</button><button type="button" className="btn secondary" onClick={()=>setConfirmReset(false)}>Cancel</button></div></div>}
        </div>
        <div className="menu-group practice-switcher">
          <label className="menu-label" htmlFor="practice-language">New synthetic practice</label>
          <div className="practice-row">
            <select id="practice-language" value={practiceLanguage} onChange={e=>{if(isStudioLanguage(e.target.value)){setPracticeLanguage(e.target.value);setConfirmPractice(false);}}}>
              {studioLanguages.map(({code,name,native})=><option key={code} value={code}>{name}{native!==name?" · "+native:""}</option>)}
            </select>
            <button type="button" className="btn secondary" onClick={()=>{setConfirmPractice(true);setConfirmReset(false);}}>Load sample</button>
          </div>
          {confirmPractice&&<div className="confirm" role="alert"><p>Replace this local project, including releases, unsent input and recordings, with a new {languageName(practiceLanguage)} synthetic practice sample? Export your current work first if needed. Sample translations are not independently language-reviewed. </p><div className="button-row"><button type="button" className="btn primary" onClick={()=>{replaceStudio(createProject(practiceLanguage),"tuck","Synthetic practice loaded. The learner translation needs local review.");close();}}>Confirm new sample</button><button type="button" className="btn secondary" onClick={()=>setConfirmPractice(false)}>Cancel</button></div></div>}
        </div>
        <div className="menu-group">
          <a href="./labs.html" className="menu-item"><Icon name="labs"/>Skill Labs<Arrow/></a>
          <a href="https://github.com/Abm32/skill-compiler" className="menu-item"><Icon name="link"/>GitHub<Arrow/></a>
        </div>
      </>}/>
    <section className="lesson-bar" aria-label="Current lesson">
      <div className="lesson-identity">
        <p className="lesson-breadcrumb"><span>Lesson</span><span className="language-pair">{languageName(project.draft.sourceLanguage)} <Arrow/> {languageName(project.draft.targetLanguage)}</span></p>
        <h1 lang={htmlLanguageTag(project.draft.targetLanguage)}>{project.draft.title||"Untitled lesson"}</h1>
        <p className="lesson-description">Compile human expertise. Capture the source, repair missing cues, and release a reviewed lesson.</p>
      </div>
      <div className="project-status">
        <span className={issues.length?"status-pill needs-check":"status-pill clear-check"}><i/>{issues.length ? `${issues.length} ${issues.length===1?"diagnostic":"diagnostics"}` : "No structural findings"}</span>
        <span className="status-pill">{project.releases.length} {project.releases.length===1?"release":"releases"}</span>
      </div>
    </section>
    <div className={`workspace-grid ${mode.toLowerCase()}-grid`}>
      {mode==="Teach"&&<Teach key={studioEpoch} graph={project.draft} selected={node} issues={issues} onSelect={setSelected} onDebug={openDebug} onDraft={acceptOperatorDraft}/>}
      {mode==="Debug"&&<Debug project={project} selected={node} issues={issues} onSelect={setSelected} onSaveCue={(id,s,t)=>{change(p=>editCue(p,id,s,t),"Clarification saved. Review this revision again.");}} onSaveTranslation={(id,t)=>{change(p=>editTranslation(p,id,t),"Translation updated. Review this revision again.");}} onReview={kind=>{change(p=>reviewDraft(p,kind),"Local review recorded for this revision.");}} onPublish={()=>{if(change(p=>publish(p),"Reviewed release published.")){setVersion((latest?.version??0)+1);}}} onLearn={openLearn}/>}
      {mode==="Learn"&&<Learn project={project} version={version} onVersion={setVersion} onReport={(v,id,message)=>{change(p=>reportStuck(p,v,id,message),"Question saved against release v"+v+".");}} onDebug={openDebug} onExport={v=>downloadText(exportRelease(project,v),"skill-release-v"+v+".json")}/>}
    </div>
    {diff&&<section className="panel quiet version-diff"><p className="eyebrow">Version history</p><h2>v{previous!.version} → v{latest!.version}</h2><p>Changed: {diff.changed.join(", ")||"None"} · Added: {diff.added.join(", ")||"None"} · Removed: {diff.removed.join(", ")||"None"}</p></section>}
    <Toast notice={notice} onDismiss={()=>setNotice("")}/>
    <footer><strong>Skill Compiler · Research prototype</strong><p>Sample data is synthetic. Review is a local attestation, not proof of identity or skill completeness. Recording does not send data automatically.</p></footer>
  </main>;
}
