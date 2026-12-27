import { htmlLanguageTag } from "../../src/languages";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { unusedSource, type Graph, type validateGraph } from "../../src/graph";
import { releaseIssues, type Project } from "../../src/project";
import { exampleCorrectionFor } from "../../src/fixture";
import { Rail, Say, type OrbState } from "./Agent";
import { Arrow, Icon, includesSampleSource, languageName, plainIssue, stepLabel } from "./common";
import type { Step } from "./common";
import { OutsideReview, OutsideSuggestions, useOutsideReview } from "./OutsideReview";

type Props = {
  project: Project;
  selected?: Step;
  issues: ReturnType<typeof validateGraph>;
  onSelect: (id: string) => void;
  onSaveCue: (id: string, source: string, translation: string) => void;
  onSaveTranslation: (id: string, translation: string) => void;
  onReview: (kind: "source" | "translation" | "structure") => void;
  onPublish: () => void;
  onLearn: (version: number) => void;
};

function CueEditor({ graph, node, needed, onSave }: {
  graph: Graph; node: Step; needed: boolean; onSave: Props["onSaveCue"];
}) {
  const [source, setSource] = useState(node.cueAnchor?.quote ?? "");
  const [target, setTarget] = useState(node.cue ?? "");
  const example = exampleCorrectionFor(graph.targetLanguage);
  const canUseExample = example && includesSampleSource(graph) && node.id === example.nodeId;
  const changed = source.trim() !== (node.cueAnchor?.quote ?? "") || target.trim() !== (node.cue ?? "");
  function submit(event: FormEvent) {
    event.preventDefault();
    onSave(node.id, source, target);
  }
  return (
    <form className={needed ? "edit-section cue-form needs" : "edit-section cue-form"} onSubmit={submit}>
      <div className="edit-head"><h3>What should the learner look for?</h3>
        {canUseExample && <button type="button" className="text-button" data-testid="use-example" onClick={() => {
          setSource(example.sourceCue);
          setTarget(example.learnerCue);
        }}>Fill in an example</button>}</div>
      <p className="field-note">How can the learner see or feel that this step went right? Say it the way you would say it in person.</p>
      <label className="field">In your words <span className="field-language">{languageName(graph.sourceLanguage)}</span>
        <textarea data-testid="source-cue" lang={htmlLanguageTag(graph.sourceLanguage)} value={source} rows={2}
          onChange={(event) => setSource(event.target.value)} required />
      </label>
      <label className="field">The same, for the learner <span className="field-language">{languageName(graph.targetLanguage)}</span>
        <textarea data-testid="learner-cue" lang={htmlLanguageTag(graph.targetLanguage)} value={target} rows={2}
          onChange={(event) => setTarget(event.target.value)} required />
      </label>
      <button type="submit" data-testid="save-cue" className={needed || changed ? "btn primary" : "btn secondary"}
        disabled={!source.trim() || !target.trim() || !changed}>Save</button>
    </form>
  );
}

function TranslationEditor({ node, language, onSave }: {
  node: Step; language: string; onSave: Props["onSaveTranslation"];
}) {
  const [wording, setWording] = useState(node.translation);
  return (
    <details className="disclosure edit-section translation-form">
      <summary>Change what the learner reads</summary>
      <form onSubmit={(event) => { event.preventDefault(); onSave(node.id, wording); }}>
        <label className="field">What the learner reads <span className="field-language">{languageName(language)}</span>
          <textarea data-testid="translation-input" lang={htmlLanguageTag(language)} rows={3} value={wording}
            onChange={(event) => setWording(event.target.value)} required />
        </label>
        <button type="submit" className="btn secondary" data-testid="save-translation"
          disabled={!wording.trim() || wording.trim() === node.translation}>Save</button>
      </form>
    </details>
  );
}

/** `confirmed` is the teacher's word for this revision; `locked` while the draft still has findings. */
function EvidenceComparison({ graph, confirmed, locked, reading, onConfirm }: { graph: Graph; confirmed: boolean; locked: boolean; reading: boolean; onConfirm: () => void }) {
  const unused = unusedSource(graph);
  return (<>
    {/* A lost branch or a missing instruction is never taken as settled: the teacher has to say so. */}
    {(graph.repaired || unused.length > 0) && <div className="unused-source" data-testid="structure-note" role="note">
      {graph.repaired && <p className="field-note" data-testid="repaired-note"><strong>Steps put in the order you spoke.</strong> The steps Sarvam sent did not fit together, so each step now simply follows the one before it. A choice or a retry you described is now a plain sentence. If the lesson needs that choice, make the lesson again.</p>}
      {unused.length > 0 && <div data-testid="unused-source">
        <p className="field-note"><strong>Not in any step.</strong> You said these words, but no step uses them. If the learner needs one of them, make the lesson again, or add it to a step as what to look for, before you confirm.</p>
        <ul lang={htmlLanguageTag(graph.sourceLanguage)}>{unused.map((part, index) => <li key={index}>{part}</li>)}</ul>
      </div>}
      <button type="button" data-testid="confirm-structure" className={locked || confirmed ? "btn secondary" : "btn primary"}
        disabled={locked || confirmed} onClick={onConfirm}>{confirmed ? "Confirmed" : "I have read this. It is the lesson I teach"}</button>
    </div>}
    {/* Once the steps are sound, reading them is the job, so the list is already open. */}
    <details className="disclosure comparison" open={reading}>
      <summary>Read all {graph.nodes.length} steps side by side</summary>
      <ol className="comparison-list">
        {graph.nodes.map((node, index) => <li key={`${node.id}-${index}`}>
          <h4>{stepLabel(graph, node.id)}</h4>
          <div className="comparison-columns">
            <div>
              <span className="eyebrow">{languageName(graph.sourceLanguage)} · you said</span>
              <p lang={htmlLanguageTag(graph.sourceLanguage)}>{node.instruction || "Your words are missing"}</p>
              {node.anchor?.quote && node.anchor.quote !== node.instruction && <p className="quote-caption" lang={htmlLanguageTag(graph.sourceLanguage)}>{node.anchor.quote}</p>}
              {node.cueAnchor && <p className="quote-caption"><span className="step-tag">Look for</span> <span lang={htmlLanguageTag(graph.sourceLanguage)}>{node.cueAnchor.quote}</span></p>}
            </div>
            <div>
              <span className="eyebrow">{languageName(graph.targetLanguage)} · the learner reads</span>
              <p lang={htmlLanguageTag(graph.targetLanguage)}>{node.translation || "The learner’s words are missing"}</p>
              {node.cue && <p className="quote-caption"><span className="step-tag">Look for</span> <span lang={htmlLanguageTag(graph.targetLanguage)}>{node.cue}</span></p>}
            </div>
          </div>
          {node.kind === "choice" && <div className="quote-caption" data-testid={`review-choices-${node.id}`}>
            <p className="eyebrow">Check each choice</p>
            <ul>{graph.edges.filter(edge=>edge.from===node.id).map((edge,i)=>
              <li key={i}><span lang={edge.label ? htmlLanguageTag(graph.targetLanguage) : undefined}>{edge.label || "(no name)"}</span> <Arrow/> {stepLabel(graph, edge.to)}</li>)}</ul>
          </div>}
        </li>)}
      </ol>
    </details>
  </>);
}

function ReviewPanel({ project, onReview, onPublish, onLearn }: Pick<Props, "project" | "onReview" | "onPublish" | "onLearn">) {
  const issues = releaseIssues(project);
  const structuralBlockers = issues.some(issue => !["STRUCTURE_REVIEW_REQUIRED", "SOURCE_REVIEW_REQUIRED", "TRANSLATION_REVIEW_REQUIRED", "ALREADY_RELEASED"].includes(issue.code));
  // A repaired or incomplete draft is confirmed by the teacher before either language is verified.
  const unconfirmed = issues.some(issue => issue.code === "STRUCTURE_REVIEW_REQUIRED");
  const latest = project.releases[project.releases.length - 1];
  const version = (latest?.version ?? 0) + 1;
  const released = issues.some(issue => issue.code === "ALREADY_RELEASED");
  // Whenever a saved change makes source review the next thing to do, bring it into view (a frame later, once the agent's new sentence has settled the layout).
  const panel = useRef<HTMLElement>(null);
  const awaiting = !structuralBlockers && !released && !project.review.source;
  const wasAwaiting = useRef(awaiting);
  useEffect(() => {
    if (awaiting && !wasAwaiting.current) requestAnimationFrame(() => {
      // Only when the top of the panel, where the review buttons are, is not already on screen.
      const top = panel.current?.getBoundingClientRect().top ?? 0;
      if (top < 0 || top > innerHeight * .4) panel.current?.scrollIntoView({ block: "start", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    });
    wasAwaiting.current = awaiting;
  }, [awaiting]);
  // Only the next thing to do is dressed as the primary action.
  const next = (kind: "source" | "translation") => !structuralBlockers && !unconfirmed && !project.review[kind] && (kind === "source" || !!project.review.source);
  return (
    <section ref={panel} className={issues.length ? "panel review-panel" : "panel review-panel ready"} aria-labelledby="review-heading">
      {/* Review stays folded until the draft itself is sound, so there is one thing to do at a time. */}
      <details className="disclosure fold" open={!structuralBlockers}>
        <summary><span><span className="eyebrow">Before a learner sees it</span><h2 id="review-heading">{released ? "The lesson is ready" : issues.length ? "Check both languages" : "Ready to finish"}</h2></span>
          {structuralBlockers && <span className="lang-chip"><Icon name="lock" />Fix the steps first</span>}</summary>
        <p className="field-note">Read every step in both languages. Look closely at numbers, left and right, and words like “not”. If you cannot read {languageName(project.draft.targetLanguage)}, ask someone who can. Change a step later and you are asked again.</p>
        <EvidenceComparison graph={project.draft} confirmed={!unconfirmed} locked={structuralBlockers} reading={!structuralBlockers && !released} onConfirm={() => onReview("structure")} />
        <div className="review-actions">
          <div><p><span className={"review-marker "+(project.review.source?"review-done":"")}>{project.review.source?<Icon name="check"/>:"1"}</span> Your words</p><button type="button" data-testid="review-source" className={next("source") ? "btn primary" : "btn secondary"}
            disabled={structuralBlockers || unconfirmed || !!project.review.source} onClick={() => onReview("source")}>{project.review.source ? "Checked" : "Yes, this is what I said"}</button></div>
          <div><p><span className={"review-marker "+(project.review.translation?"review-done":"")}>{project.review.translation?<Icon name="check"/>:"2"}</span> The learner’s words</p><button type="button" data-testid="review-translation" className={next("translation") ? "btn primary" : "btn secondary"}
            disabled={structuralBlockers || unconfirmed || !!project.review.translation} onClick={() => onReview("translation")}>{project.review.translation ? "Checked" : "Yes, it means the same"}</button></div>
        </div>
        <div className="publish-box">
          <p className="eyebrow">{released ? `Version ${latest!.version} is ready for learners` : issues.length ? "Still to do" : "All done"}</p>
          {issues.length > 0 && !released && <ul className="blocker-list" aria-label="Still to do">
            {issues.map((issue, index) => <li key={index}>{plainIssue(project.draft, issue)}</li>)}
          </ul>}
          {/* Nothing new to publish until the draft changes, so the button waits out of sight. */}
          <button type="button" data-testid="publish" className="btn primary" disabled={issues.length > 0} hidden={released}
            onClick={onPublish}>Finish version {version} <Arrow /></button>
          {latest && <button type="button" className={released ? "btn primary" : "text-button"} onClick={() => onLearn(latest.version)}>Open the lesson <Arrow /></button>}
        </div>
      </details>
    </section>
  );
}

export default function Debug({ project, selected, issues, onSelect, onSaveCue, onSaveTranslation, onReview, onPublish, onLearn }: Props) {
  const graph = project.draft;
  const outside = useOutsideReview(graph);
  const blockers = releaseIssues(project);
  const blocked = (code: string) => blockers.some(issue => issue.code === code);
  const latest = project.releases.at(-1);
  const first = issues[0];
  const report = latest && project.reports.findLast(item => item.version === latest.version);
  const stuck = !first && blocked("ALREADY_RELEASED") ? report : undefined;
  // One problem at a time, in the order the teacher will be asked about them.
  const label = (id: string) => stepLabel(graph, id);
  let state: OrbState = "idle";
  let line: string;
  if (first) line = first.code === "missing_cue" && first.nodeId
    ? `${label(first.nodeId)} does not say what to look for. How will the learner know it went right?`
    : `${plainIssue(graph, first)} Fix this first.`;
  // A stuck learner is work to do, not a finished state: no tick, and the question comes first.
  else if (stuck) line = `A learner got stuck on ${label(stuck.nodeId).toLowerCase()} of version ${stuck.version}. Read the question, then make the step clearer.`;
  else if (blocked("ALREADY_RELEASED")) {
    state = "done";
    line = `Version ${latest!.version} is ready. Open the lesson, or change a step to start the next version.`;
  }
  else if (blocked("STRUCTURE_REVIEW_REQUIRED")) line = graph.repaired
    ? "The steps Sarvam sent did not fit together, so I laid them out in the order you spoke. Read the note and confirm it."
    : "Some of your words are in no step. Read the note and confirm it.";
  else if (blocked("SOURCE_REVIEW_REQUIRED")) line = "Every step says what to look for. Now read your own words in each step. Are they right?";
  else if (blocked("TRANSLATION_REVIEW_REQUIRED")) line = "Good. Now read what the learner will read. Does it mean the same?";
  else line = `Both languages are checked. Finish version ${(latest?.version ?? 0) + 1} when you are ready.`;
  const gate = [
    { label: "Fix steps", done: !issues.length },
    { label: "Your words", done: !blocked("SOURCE_REVIEW_REQUIRED") },
    { label: "Learner’s words", done: !blocked("TRANSLATION_REVIEW_REQUIRED") },
    { label: "Finish", done: blocked("ALREADY_RELEASED") },
  ];
  const current = gate.findIndex(item => !item.done);
  const position = graph.nodes.findIndex(node => node.id === selected?.id);
  return <>
    <Say state={state} line={line} />
    <Rail>
      <ol className="gate" aria-label="Progress">
        {gate.map((item, index) => <li key={item.label} className={item.done ? "done" : index === current ? "current" : ""}>
          <span className="gate-mark">{item.done ? <Icon name="check" /> : index + 1}</span>{item.label}
          <span className="sr-only">{item.done ? ", done" : index === current ? ", next" : ""}</span>
        </li>)}
      </ol>
      {first?.nodeId && first.nodeId !== selected?.id && <button type="button" className="btn secondary" onClick={() => onSelect(first.nodeId!)}>Go to {label(first.nodeId).toLowerCase()} <Arrow /></button>}
    </Rail>
    <div className={issues.length || stuck ? "surface debug-surface" : "surface debug-surface review-first"}>
      <div className="panel-stack">
        <section className="panel editor-panel" aria-labelledby="editor-heading">
          <header className="panel-head"><div><p className="eyebrow">One step at a time</p><h2 id="editor-heading">{selected ? `Step ${position + 1} of ${graph.nodes.length}` : "No steps yet"}</h2></div>
          <label className="field step-picker"><span className="picker-label">Go to step</span>
            <select value={selected?.id ?? ""} data-testid="edit-node" onChange={(event) => onSelect(event.target.value)}>
              {graph.nodes.map((node, index) => <option key={`${node.id}-${index}`} value={node.id}>{index + 1} · {issues.some(issue => issue.nodeId === node.id) ? "needs fixing · " : ""}{node.translation.slice(0, 40)}</option>)}
            </select>
          </label></header>
          {graph.repaired && <p className="field-note" data-testid="repaired-label"><span className="lang-chip">Repaired</span> The steps Sarvam sent did not fit together. They are now in the order you spoke, with no choices.</p>}
          {selected && <>
            <div className="step-evidence">
              <div className="evidence-language original-evidence"><span className="eyebrow">You said · {languageName(graph.sourceLanguage)}</span>
              <p lang={htmlLanguageTag(graph.sourceLanguage)}>{selected.anchor?.quote || selected.instruction || "Your words are missing"}</p></div>
              <div className="evidence-language learner-evidence"><span className="eyebrow">The learner reads · {languageName(graph.targetLanguage)}</span>
              <p lang={htmlLanguageTag(graph.targetLanguage)}>{selected.translation || "The learner’s words are missing"}</p></div>
            </div>
            <CueEditor key={JSON.stringify([selected.id, selected.cueAnchor, selected.cue])} graph={graph} node={selected}
              needed={issues.some(issue => issue.nodeId === selected.id && issue.code === "missing_cue")} onSave={onSaveCue} />
            <TranslationEditor key={JSON.stringify([selected.id, selected.translation])} node={selected} language={graph.targetLanguage} onSave={onSaveTranslation} />
          </>}
        </section>
        {project.reports.length > 0 && <section className={stuck ? "panel quiet report-first" : "panel quiet"} aria-labelledby="reports-heading">
          <header className="panel-head"><div><p className="eyebrow">From learners</p><h2 id="reports-heading">Questions from learners</h2></div></header>
          <ul className="reports">{project.reports.map((report, index) => {
            const exists = graph.nodes.some((node) => node.id === report.nodeId);
            return <li key={index}>
              <span className="meta">Version {report.version} · {label(report.nodeId)}</span><p>{report.message}</p>
              <button type="button" className="text-button" data-testid={`edit-report-${index}`} disabled={!exists}
                onClick={() => onSelect(report.nodeId)}>{exists ? "Fix this step" : "This step is no longer in the lesson"} <Arrow /></button>
            </li>;
          })}</ul>
        </section>}
        {/* Nothing a teacher needs to finish a lesson lives in here. */}
        <details className="panel quiet disclosure fold more-tools">
          <summary><span><h2>More tools</h2></span></summary>
          <p className="field-note">Want a second reader? Copy the lesson as text, give it to a reviewer of your own, and paste the reply back to have it checked here. You do not need this to finish a lesson.</p>
          <OutsideReview look={outside} />
        </details>
      </div>
      {outside.result && <OutsideSuggestions graph={graph} result={outside.result} onSelect={onSelect} />}
      <aside className="panel-stack" aria-label="Things to fix and final checks">
        <ReviewPanel project={project} onReview={onReview} onPublish={onPublish} onLearn={onLearn} />
        <section className={`panel quiet diagnostics ${issues.length ? "has-issues" : "checks-clear"}`} aria-labelledby="diagnostics-heading">
          {/* A missing answer is already the agent's sentence and the form in front of you; other findings open on their own. */}
          <details className="disclosure fold" open={issues.some(issue => issue.code !== "missing_cue")}>
            <summary><span><h2 id="diagnostics-heading">Things to fix</h2></span>
              <span className="count-chip" data-testid="issue-count">{issues.length}</span></summary>
            {issues.length ? <ul className="issue-list">{issues.map((issue, index) => <li key={index}>
              <p>{plainIssue(graph, issue)}</p>
              {issue.nodeId && <button className="text-button" type="button" data-testid={`issue-${index}`}
                onClick={() => onSelect(issue.nodeId!)}>Go to {label(issue.nodeId).toLowerCase()} <Arrow /></button>}
            </li>)}</ul> : <p className="no-issues">Nothing to fix.</p>}
          </details>
        </section>
      </aside>
    </div>
  </>;
}
