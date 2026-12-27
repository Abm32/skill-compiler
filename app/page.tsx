"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent, type CSSProperties } from "react";
import Teach, { teachLine } from "./components/Teach";
import Debug from "./components/Debug";
import Learn from "./components/Learn";
import { Agent, AgentStage, Orb, type Voice } from "./components/Agent";
import { Header, Toast } from "./components/Shell";
import { Arrow, Icon, downloadText, includesSampleSource, languageName, morph, stepLabel, type Mode } from "./components/common";
import { useLocalOperator } from "./components/local-client";
import { diffGraphs, validateGraph } from "../src/graph";
import { htmlLanguageTag, isStudioLanguage, studioLanguages, type StudioLanguage } from "../src/languages";
import {createProject,editCue,editTranslation,exportDraft,exportRelease,importDraft,publish,reportStuck,restoreProject,reviewDraft,type Project} from "../src/project";

const key="skill-compiler:studio:v1";
const sampleKey=key+":sample";
// The middle stage is "Check" to the people using it; "Debug" stays only as its name in the code.
const stages:{stage:Mode;label:string;detail:string}[]=[
  {stage:"Teach",label:"Teach",detail:"Say how you do it"},
  {stage:"Debug",label:"Check",detail:"Fix and check every step"},
  {stage:"Learn",label:"Learn",detail:"Follow the finished lesson"},
];

export default function Home() {
  const [project,setProject]=useState<Project>(()=>createProject());
  const [loaded,setLoaded]=useState(false);
  const [mode,setMode]=useState<Mode>("Teach");
  const [selected,setSelected]=useState("tuck");
  const [version,setVersion]=useState(0);
  const [notice,setNotice]=useState("");
  // Problems stay until dismissed; everything else leaves on its own.
  const [sticky,setSticky]=useState(false);
  function note(text:string,problem=false){setNotice(text);setSticky(problem);}
  const dismiss=useCallback(()=>setNotice(""),[]);
  // One agent stays mounted for the whole visit. Stages speak through it and add their own controls under it.
  const [voice,setVoice]=useState<Voice>(()=>({line:teachLine(project.draft,validateGraph(project.draft))}));
  const say=useCallback((next:Voice)=>setVoice(now=>now.state===next.state&&now.line===next.line&&now.pipeline?.join()===next.pipeline?.join()?now:next),[]);
  const [slot,setSlot]=useState<HTMLElement|null>(null);
  const orb=useRef<HTMLSpanElement>(null);
  const stage=useMemo(()=>({say,slot,orb}),[say,slot]);
  // Counts real completed changes, so the orb can acknowledge each one.
  const [ack,setAck]=useState(0);
  // Once the agent's sentence has fully gone behind the header, a small copy of the agent docks under it.
  const [docked,setDocked]=useState(false);
  useEffect(()=>{
    const voice=orb.current?.closest(".agent")?.querySelector(".agent-voice");
    if(!voice)return;
    const watch=new IntersectionObserver(([entry])=>setDocked(!entry!.isIntersecting),{rootMargin:"-72px 0px 0px 0px"});
    watch.observe(voice);
    return ()=>watch.disconnect();
  },[]);
  const [confirmReset,setConfirmReset]=useState(false);
  // A studio that can make lessons opens on the teacher's own lesson. The sample is shown once they ask for it.
  const operator=useLocalOperator();
  const [sampleChosen,setSampleChosen]=useState(false);
  function chooseSample(yes:boolean){
    setSampleChosen(yes);
    try{if(yes)localStorage.setItem(sampleKey,"1");else localStorage.removeItem(sampleKey);}catch{/* The choice then lasts for this visit only. */}
  }
  const start=!sampleChosen&&includesSampleSource(project.draft)&&(operator.status.configured||(process.env.SKILL_COMPILER_LIVE==="1"&&!operator.checked));
  const [practiceLanguage,setPracticeLanguage]=useState<StudioLanguage>("en-IN");
  const [confirmPractice,setConfirmPractice]=useState(false);
  // A replacement or stage exit invalidates work started for the previous studio.
  const epoch=useRef(0);
  const [studioEpoch,setStudioEpoch]=useState(0);
  useEffect(()=>{
    try {
      setSampleChosen(localStorage.getItem(sampleKey)==="1");
      const saved=localStorage.getItem(key);
      if(saved) {
        const p=restoreProject(saved);
        setProject(p);
        setVersion(p.releases.at(-1)?.version??0);
      }
    } catch { note("Your saved lesson could not be opened, so the sample lesson is shown.",true); }
    setLoaded(true);
  },[]);
  useEffect(()=>{
    if(loaded) {
      try {localStorage.setItem(key,JSON.stringify(project));}
      catch {note("This browser cannot save your work. Save the lesson as a file before you leave.",true);}
    }
  },[project,loaded]);
  const issues=validateGraph(project.draft);
  const node=project.draft.nodes.find(n=>n.id===selected)??project.draft.nodes[0];
  const latest=project.releases.at(-1);
  const previous=project.releases.at(-2);
  const diff=latest&&previous?diffGraphs(previous.graph,latest.graph):null;
  // A change the agent's own sentence already reports needs no notice; the orb acknowledges it instead.
  function change(transform:(p:Project)=>Project,message="") {
    try { const updated=transform(project);invalidateStudio();setProject(updated);note(message);setAck(count=>count+1);return true; }
    catch(e){note(e instanceof Error?e.message:"That change could not be made.",true);return false;}
  }
  function invalidateStudio(){setStudioEpoch(++epoch.current);}
  function navigate(stage:Mode){
    if(stage===mode)return;
    // Going on to check or follow the lesson on screen is a choice to use it.
    if(!sampleChosen)chooseSample(true);
    // The epoch moves at once, so a response still in flight is refused; the stage being left is only torn down inside the transition, not redrawn first.
    const next=++epoch.current;
    // An acknowledgement belongs to the stage where the change was made; it does not follow the agent into the next one.
    morph(()=>{setStudioEpoch(next);setMode(stage);setNotice("");},()=>{document.querySelectorAll("[data-ack]").forEach(el=>el.removeAttribute("data-ack"));settle(stage);});
  }
  // A new stage starts at its top. On a phone, Learn opens on the lesson card itself.
  function settle(stage:Mode){
    const card=stage==="Learn"&&matchMedia("(max-width: 899px)").matches?document.querySelector(".learning-card"):null;
    if(card)card.scrollIntoView({block:"start"});else window.scrollTo(0,0);
  }
  function replaceStudio(p:Project,selectedId:string,message:string,chosen=true){
    chooseSample(chosen);invalidateStudio();setProject(p);setVersion(0);setSelected(selectedId);setMode("Teach");note(message);setConfirmReset(false);setConfirmPractice(false);
    window.scrollTo(0,0);
  }
  function openDebug(id?:string){if(id)setSelected(id);navigate("Debug");}
  function openLearn(v:number){setVersion(v);navigate("Learn");}
  function acceptOperatorDraft(payload:unknown){
    if(epoch.current!==studioEpoch)return false;
    if(project.releases.length>0&&!window.confirm("Replace the lesson you have now, and its finished versions, with this new one? Save it as a file first if you want to keep it."))return false;
    try{const p=importDraft(JSON.stringify(payload));replaceStudio(p,p.draft.nodes[0]?.id??"",p.draft.repaired
      ?"Your lesson is here, with a repair. The steps Sarvam sent did not fit together, so they are in the order you spoke and any choice or retry is a plain sentence."
      :"Your lesson is here. Check that the steps are in the order you teach them.");return true;}catch(e){note(e instanceof Error?e.message:"That lesson could not be opened.",true);return false;}
  }
  async function loadFile(e:ChangeEvent<HTMLInputElement>){
    const file=e.target.files?.[0];e.target.value="";
    if(!file)return;
    if(file.size>4_000_000){note("Choose a lesson file under 4 MB.",true);return;}
    const importEpoch=epoch.current;
    try {
      if(project.releases.length>0&&!window.confirm("Opening a file replaces the lesson you have now and its finished versions. Save it as a file first if you want to keep it."))return;
      const p=importDraft(await file.text());
      if(importEpoch!==epoch.current)return;
      replaceStudio(p,p.draft.nodes[0]?.id??"","Lesson file opened. Check it before a learner sees it.");
    } catch(e){if(importEpoch===epoch.current)note(e instanceof Error?e.message:"That file could not be opened.",true);}
  }
  // What changed between the last two versions, by step number.
  const changes=diff&&([["Changed",diff.changed],["Added",diff.added],["Removed",diff.removed]] as const).filter(([,ids])=>ids.length)
    .map(([word,ids])=>`${word}: ${ids.map(id=>stepLabel(latest!.graph.nodes.some(n=>n.id===id)?latest!.graph:previous!.graph,id)).join(", ")}`).join(" · ");
  return <main className="studio">
    <Header chip="Saved on this device" onMenuClose={()=>{setConfirmReset(false);setConfirmPractice(false);}}
      nav={<nav className="stage-nav" aria-label="Stages" style={{"--i":stages.findIndex(s=>s.stage===mode)} as CSSProperties}>
        <span className="stage-thumb" aria-hidden="true"/>
        {stages.map(({stage,label,detail},i)=><button key={stage} type="button" title={detail} aria-label={`${i+1} ${label}`} aria-current={mode===stage?"page":undefined} onClick={()=>{if(stage==="Learn"&&!version)setVersion(latest?.version??0);navigate(stage);}} className={mode===stage?"active":""}>
          <span className="stage-index">{i+1}</span>{label}
        </button>)}
      </nav>}
      menu={close=><>
        <div className="menu-group">
          <p className="menu-label">This lesson</p>
          <button type="button" className="menu-item" aria-expanded={confirmReset} onClick={()=>{setConfirmReset(!confirmReset);setConfirmPractice(false);}}><Icon name="reset"/>Start over</button>
          {confirmReset&&<div className="confirm" role="alert"><p>Throw away this lesson, its finished versions and anything typed or recorded, and bring back the sample? </p><div className="button-row"><button type="button" className="btn danger" onClick={()=>{replaceStudio(createProject(),"tuck","Started over.",false);close();}}>Yes, start over</button><button type="button" className="btn secondary" onClick={()=>setConfirmReset(false)}>Cancel</button></div></div>}
        </div>
        <div className="menu-group practice-switcher">
          <label className="menu-label" htmlFor="practice-language">Sample lesson for a learner who reads</label>
          <div className="practice-row">
            <select id="practice-language" value={practiceLanguage} onChange={e=>{if(isStudioLanguage(e.target.value)){setPracticeLanguage(e.target.value);setConfirmPractice(false);}}}>
              {studioLanguages.map(({code,name,native})=><option key={code} value={code}>{name}{native!==name?" · "+native:""}</option>)}
            </select>
            <button type="button" className="btn secondary" onClick={()=>{setConfirmPractice(true);setConfirmReset(false);}}>Load sample</button>
          </div>
          {confirmPractice&&<div className="confirm" role="alert"><p>Replace this lesson, its finished versions and anything typed or recorded, with the sample in {languageName(practiceLanguage)}? Save your lesson as a file first if you want to keep it. The sample’s wording has not been checked by a language expert. </p><div className="button-row"><button type="button" className="btn primary" onClick={()=>{replaceStudio(createProject(practiceLanguage),"tuck","Sample loaded. Its wording still needs your check.");close();}}>Yes, load it</button><button type="button" className="btn secondary" onClick={()=>setConfirmPractice(false)}>Cancel</button></div></div>}
        </div>
        <div className="menu-group">
          <p className="menu-label">Lesson files</p>
          <label className="menu-item file-button"><Icon name="import"/>Open a lesson file<input type="file" accept=".json,application/json" onChange={e=>{close();void loadFile(e);}}/></label>
          <button type="button" className="menu-item" onClick={()=>{downloadText(exportDraft(project),"skill-draft.json");close();}}><Icon name="export"/>Save lesson as a file</button>
        </div>
        <div className="menu-group">
          <p className="menu-label">For developers</p>
          <a href="./labs.html" className="menu-item"><Icon name="labs"/>Skill Labs<Arrow/></a>
          <a href="https://github.com/Abm32/skill-compiler" className="menu-item"><Icon name="link"/>GitHub<Arrow/></a>
        </div>
      </>}/>
    {/* The first screen says who this is for and what to press. There is one gold button: make my lesson, or fix the lesson on screen. */}
    {mode==="Teach"&&<section className="pitch" aria-label="What Skill Compiler does">
      <div>
        <p className="eyebrow">For anyone who teaches a hands-on skill</p>
        <p className="pitch-headline">Explain it once. Find the step that leaves a learner stuck.</p>
        <p className="pitch-sub">Say how you do it, in your own language. You get a step-by-step lesson in the learner’s language, and you check every step before a learner sees it.</p>
      </div>
      <div className="pitch-try">
        <p className="eyebrow" id="pitch-try">{start?"How it works":"Try the sample in a minute"}</p>
        {start?<ol aria-labelledby="pitch-try"><li>Say how you do it, in your own language</li><li>Check each step and say yes</li><li>A learner follows the lesson</li></ol>
          :<ol aria-labelledby="pitch-try"><li>Fix the one step that is flagged</li><li>Say yes to both languages, then finish</li><li>Follow the lesson like a learner</li></ol>}
        <a className="text-button" href="./walkthrough.mp4" target="_blank" rel="noreferrer">Watch the walkthrough (72 s, no sound) <Arrow/></a>
      </div>
    </section>}
    {!(start&&mode==="Teach")&&<section className="lesson-bar compact" aria-label="Current lesson">
      <div className="lesson-identity">
        <p className="lesson-breadcrumb"><span>Lesson</span><span className="language-pair">{languageName(project.draft.sourceLanguage)} <Arrow/> {languageName(project.draft.targetLanguage)}</span></p>
        <h1 lang={htmlLanguageTag(project.draft.targetLanguage)}>{project.draft.title||"Lesson without a name"}</h1>
      </div>
      <div className="project-status">
        <span className={issues.length?"status-pill needs-check":"status-pill clear-check"}><i/>{issues.length ? `${issues.length} ${issues.length===1?"thing":"things"} to fix` : "Nothing to fix"}</span>
        <span className="status-pill">{latest ? `Version ${latest.version} ready` : "Not finished yet"}</span>
      </div>
    </section>}
    {docked&&<div className="agent-dock" aria-hidden="true" data-state={voice.state??"idle"}><Orb size="mini" state={voice.state} ack={ack}/><p>{voice.line}</p></div>}
    <AgentStage.Provider value={stage}>
    <div className={`workspace-grid ${mode.toLowerCase()}-grid`}>
      <aside className="rail" aria-label="Your guide"><Agent {...voice} orbRef={orb} ack={ack}/><div className="rail-slot" ref={setSlot}/></aside>
      {mode==="Teach"&&<Teach key={studioEpoch} graph={project.draft} issues={issues} onDebug={openDebug} onDraft={acceptOperatorDraft} start={start} onSample={()=>chooseSample(true)} operator={operator}/>}
      {mode==="Debug"&&<Debug project={project} selected={node} issues={issues} onSelect={setSelected} onSaveCue={(id,s,t)=>{
        // After an answer is saved, the next step that still needs one comes up by itself.
        let next:string|undefined;
        if(change(p=>{const updated=editCue(p,id,s,t);next=validateGraph(updated.draft).find(issue=>issue.nodeId)?.nodeId;return updated;})&&next)setSelected(next);
      }} onSaveTranslation={(id,t)=>{change(p=>editTranslation(p,id,t),"Saved. Please check both languages again.");}} onReview={kind=>{change(p=>reviewDraft(p,kind));}} onPublish={()=>{if(change(p=>publish(p))){setVersion((latest?.version??0)+1);}}} onLearn={openLearn}/>}
      {mode==="Learn"&&<Learn project={project} version={version} onVersion={setVersion} onReport={(v,id,message)=>{change(p=>reportStuck(p,v,id,message),"Question sent. The teacher sees it on this step of version "+v+".");}} onDebug={openDebug} onExport={v=>downloadText(exportRelease(project,v),"skill-release-v"+v+".json")}/>}
    </div>
    </AgentStage.Provider>
    {diff&&<section className="panel quiet version-diff"><p className="eyebrow">What changed</p><h2>Version {previous!.version} to version {latest!.version}</h2><p>{changes||"Nothing changed."}</p></section>}
    <Toast notice={notice} sticky={sticky} onDismiss={dismiss}/>
    <footer><strong>Skill Compiler · Research prototype</strong><p>The sample lesson is made up. Your yes on this device is your own word, not proof of who you are or that a lesson is complete. Nothing is recorded or sent unless you press a button.</p></footer>
  </main>;
}
