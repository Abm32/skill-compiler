"use client";

import {useEffect,useRef,useState, type CSSProperties, type FormEvent} from "react";
import {paperParcelDraft} from "../../src/fixture";
import {importDraft} from "../../src/project";
import {studioLanguages} from "../../src/languages";
import type {Graph} from "../../src/graph";
import type {RehearsalResult} from "../../src/labs/rehearse";
import type {TriageResult} from "../../src/labs/triage";
import type {CueCardResult, CueCardCandidate} from "../../src/labs/document";
import type {DictateResult} from "../../src/labs/dictate";
import {reachable,toPcmWavBase64} from "../components/local-client";
import {Agent, type OrbState} from "../components/Agent";
import {Header} from "../components/Shell";
import {Arrow, Icon} from "../components/common";

const labs=[
  {id:"rehearse", product:"Token Factory", title:"Rehearse a step", desc:"An independent open-weight model suggests questions tied to the original words.", evidence:"Live API tested · hosted transport verified; short hosted input returned no candidate questions."},
  {id:"triage", product:"Sarvam Prism", title:"Route learner confusion", desc:"Sort an actual question into an advisory teacher inbox label.", evidence:"Live API tested · uncertain results routed to manual review."},
  {id:"document", product:"Document AI", title:"Scan a cue card", desc:"Extract material and step candidates with page locations. Review before adoption.", evidence:"Live API adapter tested · synthetic cue card; hosted route implemented, not independently live-smoked."},
  {id:"dictate", product:"Dictate", title:"Clean a spoken question", desc:"Compare the raw transcript with edited wording before copying either.", evidence:"Live API adapter tested · synthetic speech; hosted route implemented, not independently live-smoked."},
  {id:"dubbing", product:"Content Studio", title:"Dub a micro-lesson", desc:"Use one short synthetic narrator and a preset voice. Review audio and subtitles.", evidence:"Local-only prototype · provider live test pending; disabled on hosted demo for cost control."},
  {id:"voice", product:"Voice Agents", title:"Practice check-in", desc:"A workspace agent asks where a learner is stuck, without teaching beyond the release.", evidence:"Private workspace draft · behaviour tested in text chat; voice session and app connection not verified."},
  {id:"cowork", product:"Cowork", title:"Teacher QA assistant", desc:"A workspace agent checks a synthetic draft for omissions and prepares a review list.", evidence:"Private workspace agent · Playground tested with source-segment quotes. Human review required; not connected to the app. A reply can be pasted into Debug by hand and is checked there."},
] as const;
type Lab=typeof labs[number]["id"];
type Status={configured:boolean;remaining:number;hosted?:boolean};
const offline={configured:false,remaining:0};
const agentPrompts={
  voice:"You are Skill Compiler's practice check-in agent. Use only a synthetic, non-sensitive paper-folding lesson. Ask which step (start, fold, tuck, check, retuck, finish) the learner is stuck on and ask one neutral clarification question. Repeat the learner’s concern for confirmation. Do not infer the correct flap, give new physical instructions, claim completion, publish or approve a lesson. If they ask what to do, refer them to a teacher and the reviewed guide. No calls, outbound contact, personal information, tools, external links or data collection beyond this test.",
  cowork:"You are a read-only Skill Compiler teacher QA helper. Given the supplied synthetic draft, identify up to three missing observable cues, inconsistent branch labels, or ambiguities. For each concern give the segmentId and quote verbatim from the original-language segments[].text, never from a translation field. If wording is insufficient, ask a question rather than proposing an invented instruction. Return a checklist of candidate issues only; never change or approve the graph, judge a learner, contact anyone, run tools, or claim a translation is verified.",
};
// What the agent says before a lab runs. Each line describes only what that lab really does.
const intros:Record<Exclude<Lab,"voice"|"cowork">,string>={
  rehearse:"Pick a step. An independent model will guess what a learner might ask.",
  triage:"Give me a learner’s question. I will suggest which inbox it belongs in.",
  document:"Show me a synthetic cue card. I will list what I can read on it.",
  dictate:"Give me a short spoken question. I will tidy the wording for you to compare.",
  dubbing:"Give me one short synthetic narration. I will draft a dubbed version.",
};
function LanguageSelect({label,value,onChange,disabled}:{label:string;value:string;onChange:(v:string)=>void;disabled?:boolean}){
  return <label className="field">{label}<select disabled={disabled} value={value} onChange={e=>onChange(e.target.value)}>{studioLanguages.map(l=><option key={l.code} value={l.code}>{l.name}{l.name!==l.native?" · "+l.native:""}</option>)}</select></label>;
}
function download(blob:Blob,name:string){
  const url=URL.createObjectURL(blob);const a=document.createElement("a");a.href=url;a.download=name;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
async function encodeImage(file:File){
  if(file.size<1||file.size>1_000_000||!["image/png","image/jpeg"].includes(file.type))throw new Error("Choose one synthetic PNG or JPEG under 1 MB.");
  const bytes=new Uint8Array(await file.arrayBuffer());let binary="";
  for(let i=0;i<bytes.length;i+=8192)binary+=String.fromCharCode(...bytes.subarray(i,i+8192));
  return btoa(binary);
}
function Candidate({item}:{item:CueCardCandidate}){
  return <li className="lab-candidate"><strong>{item.value??"No value extracted"}</strong><p className="field-note">{item.sources.length?item.sources.map(source=>source.box?`Page ${source.page} · ${source.box.kind} ${source.box.bounds.map(n=>n.toFixed(2)).join(", ")}`:`Page ${source.page} · no source box`).join(" | "):"No source location returned."} · Review required.</p></li>;
}
function LabOutput({kind,result}:{kind:Lab;result:unknown}){
  if(!result||typeof result!=="object")return null;
  if(kind==="rehearse"){
    const r=result as RehearsalResult;
    return <><h3>Candidate questions</h3>{r.questions.length?<ol className="lab-results">{r.questions.map((q,i)=><li key={i}><strong>{q.question}</strong><p className="quote-caption">{q.evidenceId}: {q.exactQuote}</p></li>)}</ol>:<p>No candidate questions returned. This is not an approval.</p>}</>;
  }
  if(kind==="triage"){
    const r=result as TriageResult;return <><h3>{r.disposition==="manual"?"Manual triage needed":`Suggested route: ${r.route}`}</h3><p>Reported model probability: {Math.round(r.probability*100)}%. This is not calibrated accuracy and does not close the report.</p></>;
  }
  if(kind==="document"){
    const r=result as CueCardResult;return <><h3>Extraction status: {r.status.replaceAll("_"," ")}</h3>{r.manualFallback&&<p className="missing-cue">Some fields need manual inspection.</p>}<h4>Materials</h4><ul className="lab-results">{r.materials.map((item,i)=><Candidate key={i} item={item}/>)}</ul><h4>Steps</h4><ol className="lab-results">{r.steps.map((item,i)=><Candidate key={i} item={item}/>)}</ol><h4>Stop condition</h4><ul><Candidate item={r.stopCondition}/></ul>{r.manualReviewReasons.map((reason,i)=><p key={i} className="field-note">{reason}</p>)}</>;
  }
  if(kind==="dictate"){
    const r=result as DictateResult;return <><h3>Compare before using</h3>{r.finishing==="raw-fallback"&&<p className="missing-cue">Cleanup fell back to raw text.</p>}<div className="comparison-columns"><div><p className="eyebrow">Raw recognition</p><p>{r.rawTranscript}</p></div><div><p className="eyebrow">Edited suggestion</p><p>{r.editedDraft}</p></div></div><button className="btn secondary" onClick={()=>download(new Blob([r.editedDraft],{type:"text/plain;charset=utf-8"}),"question-draft.txt")}>Download editable suggestion</button></>;
  }
  if(kind==="dubbing"){
    const r=result as {status:string;audioBase64?:string;subtitles?:string};
    if(r.status!=="completed")return <p>Job started or exports are still processing. Check the existing result; do not create another job.</p>;
    return <><h3>Unreviewed audio and subtitles</h3><p>Listen locally and verify the meaning with a fluent reviewer before use.</p>{r.audioBase64&&<audio controls src={"data:audio/wav;base64,"+r.audioBase64}/>}
      {r.subtitles&&<><pre className="lab-transcript">{r.subtitles}</pre><button className="btn secondary" onClick={()=>download(new Blob([r.subtitles!],{type:"text/plain;charset=utf-8"}),"practice-subtitles.srt")}>Download SRT</button></>}</>;
  }
  return null;
}
function AgentSetup({kind}:{kind:"voice"|"cowork"}){
  const [copied,setCopied]=useState(false);
  const prompt=agentPrompts[kind]+(kind==="cowork"?"\n\nSynthetic draft:\n"+JSON.stringify(paperParcelDraft(),null,2):"");
  return <section className="panel lab-panel"><Agent inline line="This one lives in your own Sarvam workspace. Copy the setup, then review it there."/><p className="eyebrow">Workspace setup required</p><h2>{kind==="voice"?"Practice check-in agent":"Teacher QA assistant"}</h2><p className="field-note">This is a configuration draft for the real Sarvam workspace. No agent or live session is connected in this preview; no public credit-consuming endpoint is exposed.</p><pre className="lab-transcript">{prompt}</pre><div className="button-row"><button className="btn primary" onClick={async()=>{try {await navigator.clipboard.writeText(prompt);setCopied(true);}catch{setCopied(false);}}}>{copied?"Copied":"Copy agent setup"}</button> <a className="btn secondary" href="https://indus.sarvam.ai/" target="_blank" rel="noreferrer">Open Sarvam workspace <Arrow/></a></div><p><a className="text-button" href={kind==="voice"?"https://docs.sarvam.ai/voice-agents/deploy/sdks/web":"https://docs.sarvam.ai/managed-agents/cli/commands"}>Official configuration instructions</a></p></section>;
}
function LabRunner({kind,status,refresh}:{kind:Exclude<Lab,"voice"|"cowork">;status:Status;refresh:()=>void}){
  const [graph,setGraph]=useState<Graph>(()=>paperParcelDraft());
  const [node,setNode]=useState("tuck");
  const [message,setMessage]=useState("Which edge should I tuck under?");
  const [language,setLanguage]=useState("ml-IN"),[target,setTarget]=useState("en-IN");
  const [file,setFile]=useState<File|null>(null);
  const [synthetic,setSynthetic]=useState(false),[consent,setConsent]=useState(false);
  const [busy,setBusy]=useState(false),[notice,setNotice]=useState(""),[result,setResult]=useState<unknown>(null);
  const [failed,setFailed]=useState(false);
  const controller=useRef<AbortController|null>(null);
  useEffect(()=>()=>{controller.current?.abort();controller.current=null;},[]);
  const textLab=kind==="rehearse"||kind==="triage";
  const invalidate=()=>{setConsent(false);setResult(null);};
  async function loadDraft(f:File|null){
    if(!f)return;
    if(f.size>1_000_000){setNotice("Choose a Skill Compiler JSON under 1 MB.");return;}
    try{const p=importDraft(await f.text());setGraph(p.draft);setNode(p.draft.nodes[0]?.id??"");invalidate();setNotice("Local draft loaded; nothing was uploaded.");}
    catch{setNotice("Invalid or unsupported Skill Compiler draft.");}
  }
  async function run(outputOnly=false){
    if(!status.configured||!consent||busy||controller.current)return;
    setBusy(true);setFailed(false);setNotice("Using the selected Sarvam lab. Keep this tab open.");setConsent(false);setResult(null);
    const req=new AbortController();controller.current=req;
    try{
      let body:unknown;
      if(kind==="rehearse")body={kind,consent:true,graph,nodeId:node};
      else if(kind==="triage")body={kind,consent:true,graph,nodeId:node,message};
      else if(kind==="document")body={kind,consent:true,syntheticCard:synthetic,language,imageBase64:await encodeImage(file!)};
      else if(kind==="dictate")body={kind,consent:true,language,wavBase64:await toPcmWavBase64(file!)};
      else if(outputOnly)body={kind:"dubbing-output",consent:true};
      else body={kind:"dubbing-start",consent:true,syntheticSingleSpeaker:synthetic,sourceLanguage:language,targetLanguage:target,wavBase64:await toPcmWavBase64(file!)};
      if(req.signal.aborted)return;
      const res=await fetch("/api/operator/lab",{method:"POST",credentials:"same-origin",headers:{"content-type":"application/json"},body:JSON.stringify(body),redirect:"error",signal:req.signal});
      const value=await res.json() as {error?:string};
      if(!res.ok)throw new Error(value.error??"Lab unavailable.");
      if(req.signal.aborted)return;
      setResult(value);setNotice("Provider response received. Review candidates; no lesson has changed.");
    } catch(e){if(!req.signal.aborted){setFailed(true);setNotice(e instanceof Error?e.message:"Lab failed.");}}
    finally{if(controller.current===req){controller.current=null;setBusy(false);refresh();}}
  }
  const enabled=status.configured&&status.remaining>0&&consent&&!busy&&!(status.hosted&&kind==="dubbing")&&
    (textLab?!!node&&(kind!=="triage"||!!message.trim()):!!file&&((kind!=="document"&&kind!=="dubbing")||synthetic)&& (kind!=="dubbing"||language!==target));
  const state:OrbState=busy?"thinking":failed?"error":result!==null?"done":"idle";
  const line=busy?"Working on it. Keep this tab open."
    :failed?"That did not work. Nothing was changed."
    :result!==null?"Here is what came back. Treat every line as a suggestion."
    :(status.configured?"":"Preview only here. ")+intros[kind];
  return <section className="panel lab-panel">
    <Agent inline state={state} line={line}/>
    <header className="panel-head"><div><p className="eyebrow">{labs.find(l=>l.id===kind)?.product}</p><h2>{labs.find(l=>l.id===kind)?.title}</h2></div><span className="lang-chip">{status.configured?(status.hosted?"Live demo ready":"Private operator ready"):"Offline preview"}</span></header>
    {status.hosted&&status.configured&&<p className="field-note">{kind==="dubbing"?"Dubbing costs too much for the shared demo budget, so it runs only in the private local studio.":"This shared demo has a small daily budget for each visitor and for everyone together. Use invented or non-sensitive practice material here."}</p>}
    {!status.configured&&<p className="field-note">No provider call in this public preview. For the real feature, run the private local operator with your own configured Sarvam key. <a href="https://github.com/Abm32/skill-compiler#private-live-studio-recommended-for-your-own-lesson">Setup instructions</a>.</p>}
    <form onSubmit={(e:FormEvent)=>{e.preventDefault();if(enabled)void run();}}>
      {textLab?<><div className="lab-summary"><strong>{graph.title}</strong><p>Unreviewed input, read-only analysis. The default graph is synthetic.</p></div>
        <label className="field">Optional: load your local draft JSON<input type="file" accept=".json,application/json" disabled={busy} onChange={e=>void loadDraft(e.target.files?.[0]??null)}/></label>
        <label className="field">Step<select disabled={busy} value={node} onChange={e=>{setNode(e.target.value);invalidate();}}>{graph.nodes.map((n,i)=><option key={i} value={n.id}>{n.id}</option>)}</select></label>
        <p className="quote-caption">Source: {graph.nodes.find(n=>n.id===node)?.anchor?.quote??"No step selected"}</p>
        {kind==="triage"&&<label className="field">Question (the default is synthetic)<textarea maxLength={500} rows={3} disabled={busy} value={message} onChange={e=>{setMessage(e.target.value);invalidate();}}/></label>}
      </>:<>
        <LanguageSelect label={kind==="document"?"Card language":"Recording language"} value={language} onChange={v=>{setLanguage(v);invalidate();}} disabled={busy}/>
        {kind==="dubbing"&&<LanguageSelect label="Dub target language" value={target} onChange={v=>{setTarget(v);invalidate();}} disabled={busy}/>}
        <label className="field">{kind==="document"?"Select a synthetic cue-card image":"Select a short speech recording"}<input disabled={busy} type="file" accept={kind==="document"?"image/png,image/jpeg":"audio/*"} onChange={e=>{setFile(e.target.files?.[0]??null);invalidate();}}/></label>
        {kind==="document"&&<p className="field-note">One PNG/JPEG ≤1 MB. Cloud-processed; use no private or sensitive documents. Source locations are provider-reported, not verified.</p>}
        {kind==="dubbing"&&<p className="field-note">Use a single original synthetic voice clip 1–20 seconds, no music, no cloning, one target. Dubbing consumes provider credits; do not resubmit while processing.</p>}
        {kind==="dictate"&&<p className="field-note">Use a spoken question under 30 seconds. Cleaned text is editable and is not original evidence.</p>}
        {(kind==="document"||kind==="dubbing")&&<label className="consent"><input type="checkbox" checked={synthetic} disabled={busy} onChange={e=>{setSynthetic(e.target.checked);invalidate();}}/>{kind==="document"?"I confirm this is a synthetic, non-sensitive cue card.":"I confirm this is original synthetic speech with one narrator and no music."}</label>}
      </>}
      <label className="consent"><input type="checkbox" checked={consent} disabled={busy||!status.configured} onChange={e=>setConsent(e.target.checked)}/>I have permission to send this selected input to Sarvam and understand it is cloud-processed. Results are suggestions for review.</label>
      <div className="button-row"><button className="btn primary" disabled={!enabled}>{busy?"Working…":"Run selected lab"}</button>{kind==="dubbing"&&<button className="btn secondary" type="button" disabled={!status.configured||!consent||busy||status.remaining<1||!!status.hosted} onClick={()=>void run(true)}>Check existing dub</button>}</div>
      <p role="status" className="field-note">{notice}</p>
    </form>
    {result!==null&&<div className="lab-output"><LabOutput kind={kind} result={result}/></div>}
  </section>;
}
export default function LabsPage(){
  const [kind,setKind]=useState<Lab>("rehearse");
  const [status,setStatus]=useState<Status>(offline);
  async function refresh(){
    if(!reachable())return;
    try{const response=await fetch("/api/operator/lab-status",{credentials:"same-origin",cache:"no-store"});const data=await response.json() as Status;setStatus(response.ok&&typeof data.configured==="boolean"&&Number.isInteger(data.remaining)?data:offline);}
    catch{setStatus(offline);}
  }
  useEffect(()=>{void refresh();},[]);
  // Picking a lab from further down the page brings its runner, and the agent's sentence, back under the header.
  useEffect(()=>{const panel=document.querySelector(".lab-panel");if(panel&&panel.getBoundingClientRect().top<72)panel.scrollIntoView({block:"start"});},[kind]);
  return <main className="studio labs-studio">
    <Header chip={status.configured?(status.hosted?"Live · shared demo budget":`${status.remaining} local requests remaining`):"Offline · no cloud requests"}
      nav={<nav className="stage-nav pair" aria-label="Sections" style={{"--i":1} as CSSProperties}>
        <span className="stage-thumb" aria-hidden="true"/>
        <a href="./">Lesson studio</a><span aria-current="page">Skill Labs</span>
      </nav>}
      menu={()=><div className="menu-group">
        <a href="https://github.com/Abm32/skill-compiler#private-live-studio-recommended-for-your-own-lesson" className="menu-item"><Icon name="labs"/>Run the labs privately<Arrow/></a>
        <a href="https://github.com/Abm32/skill-compiler" className="menu-item"><Icon name="link"/>GitHub<Arrow/></a>
      </div>}/>
    <section className="lesson-bar"><div className="lesson-identity"><p className="lesson-breadcrumb"><span>Skill Labs</span><span className="language-pair">optional extensions</span></p><h1>Better questions. Better lessons.</h1><p className="lesson-description">Small, independent tools for teachers and learners. None bypass the Teach → Debug → Learn review process.</p></div></section>
    <div className="labs-grid"><div className="lab-list" role="group" aria-label="Skill Labs">
      {labs.map((l,i)=><button key={l.id} data-tilt="" aria-pressed={kind===l.id} style={{"--n":i} as CSSProperties} className={"lab-option"+(kind===l.id?" active":"")+(l.id==="voice"||l.id==="cowork"?" workspace":"")} onClick={e=>{setKind(l.id);e.currentTarget.scrollIntoView({inline:"center",block:"nearest",behavior:"smooth"});}}><span className="lab-product"><i>0{i+1}</i>{l.product}</span><strong>{l.title}</strong><small>{l.desc}</small><small className="lab-evidence">{l.evidence}</small></button>)}
    </div>{kind==="voice"||kind==="cowork"?<AgentSetup key={kind} kind={kind}/>:<LabRunner key={kind} kind={kind} status={status} refresh={()=>void refresh()}/>}</div>
    <footer><strong>Skill Compiler · Optional research prototypes</strong><p>The static preview does not invoke providers; a hosted live demo runs four labs under a shared credit cap. The four core Sarvam integrations remain in the lesson studio; workspace agent setup and live lab calls are separately verified. No learner outcomes are implied.</p></footer>
  </main>;
}
