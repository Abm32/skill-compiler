import { htmlLanguageTag } from "../../src/languages";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { unusedSource, type Graph, type validateGraph } from "../../src/graph";
import { releaseIssues, type Project } from "../../src/project";
import { exampleCorrectionFor } from "../../src/fixture";
import { Rail, Say, type OrbState } from "./Agent";
import { Arrow, Icon, SourceQuote, includesSampleSource, languageName, stepName } from "./common";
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
      <div className="edit-head"><h3>Teacher clarification</h3>
        {canUseExample && <button type="button" className="text-button" data-testid="use-example" onClick={() => {
          setSource(example.sourceCue);
          setTarget(example.learnerCue);
        }}>Use example cue</button>}</div>
      <p className="field-note">What can the learner see or feel when this step is right? Save the teacher’s exact words as a new source anchor.</p>
      <label className="field">Teacher’s source cue <span className="field-language">{languageName(graph.sourceLanguage)}</span>
        <textarea data-testid="source-cue" lang={htmlLanguageTag(graph.sourceLanguage)} value={source} rows={2}
          onChange={(event) => setSource(event.target.value)} required />
      </label>
      <label className="field">Learner cue <span className="field-language">{languageName(graph.targetLanguage)}</span>
        <textarea data-testid="learner-cue" lang={htmlLanguageTag(graph.targetLanguage)} value={target} rows={2}
          onChange={(event) => setTarget(event.target.value)} required />
      </label>
      <button type="submit" data-testid="save-cue" className={needed || changed ? "btn primary" : "btn secondary"}
        disabled={!source.trim() || !target.trim() || !changed}>Save cue and anchor</button>
    </form>
  );
}

function TranslationEditor({ node, language, onSave }: {
  node: Step; language: string; onSave: Props["onSaveTranslation"];
}) {
  const [wording, setWording] = useState(node.translation);
  return (
    <details className="disclosure edit-section translation-form">
      <summary>Edit learner translation</summary>
      <form onSubmit={(event) => { event.preventDefault(); onSave(node.id, wording); }}>
        <label className="field">Learner instruction <span className="field-language">{languageName(language)}</span>
          <textarea data-testid="translation-input" lang={htmlLanguageTag(language)} rows={3} value={wording}
            onChange={(event) => setWording(event.target.value)} required />
        </label>
        <button type="submit" className="btn secondary" data-testid="save-translation"
          disabled={!wording.trim() || wording.trim() === node.translation}>Save translation</button>
      </form>
    </details>
  );
}

/** `confirmed` is the teacher's word for this revision; `locked` while the draft still has findings. */
function EvidenceComparison({ graph, confirmed, locked, onConfirm }: { graph: Graph; confirmed: boolean; locked: boolean; onConfirm: () => void }) {
  const unused = unusedSource(graph);
  return (<>
    {/* A lost branch or a missing instruction is never taken as settled: the teacher has to say so. */}
    {(graph.repaired || unused.length > 0) && <div className="unused-source" data-testid="structure-note" role="note">
      {graph.repaired && <p className="field-note" data-testid="repaired-note"><strong>Steps laid out in spoken order.</strong> Sarvam’s proposal could not be used as drawn, so each step now follows the one before it, in the order you spoke. A choice or a retry you described is now a plain sentence. If the lesson needs that branch, compile again.</p>}
      {unused.length > 0 && <div data-testid="unused-source">
        <p className="field-note"><strong>Not in any step.</strong> No step or cue quotes these words of the teacher. If the learner needs one of them, compile again or put it into a step’s cue before you confirm.</p>
        <ul lang={htmlLanguageTag(graph.sourceLanguage)}>{unused.map((part, index) => <li key={index}>{part}</li>)}</ul>
      </div>}
      <button type="button" data-testid="confirm-structure" className={locked || confirmed ? "btn secondary" : "btn primary"}
        disabled={locked || confirmed} onClick={onConfirm}>{confirmed ? "Confirmed for this revision" : "I have read this. It is the lesson I teach"}</button>
    </div>}
    <details className="disclosure comparison">
      <summary>Compare all {graph.nodes.length} steps</summary>
      <ol className="comparison-list">
        {graph.nodes.map((node, index) => <li key={`${node.id}-${index}`}>
          <h4>{stepName(node.id)}</h4>
          <div className="comparison-columns">
            <div>
              <span className="eyebrow">{languageName(graph.sourceLanguage)} · teacher</span>
              <p lang={htmlLanguageTag(graph.sourceLanguage)}>{node.instruction || "Source instruction needed"}</p>
              {node.anchor?.quote && <p className="quote-caption" lang={htmlLanguageTag(graph.sourceLanguage)}><code>{node.anchor.segmentId}</code> {node.anchor.quote}</p>}
              {node.cueAnchor && <p className="quote-caption" lang={htmlLanguageTag(graph.sourceLanguage)}><code>{node.cueAnchor.segmentId}</code> {node.cueAnchor.quote}</p>}
            </div>
            <div>
              <span className="eyebrow">{languageName(graph.targetLanguage)} · learner</span>
              <p lang={htmlLanguageTag(graph.targetLanguage)}>{node.translation || "Translation needed"}</p>
              {node.cue && <p className="quote-caption" lang={htmlLanguageTag(graph.targetLanguage)}>{node.cue}</p>}
            </div>
          </div>
          {node.kind === "choice" && <div className="quote-caption" data-testid={`review-choices-${node.id}`}>
            <p className="eyebrow">Review branch conditions</p>
            <ul>{graph.edges.filter(edge=>edge.from===node.id).map((edge,i)=>
              <li key={i}><span lang={edge.label ? htmlLanguageTag(graph.targetLanguage) : undefined}>{edge.label || "(missing condition)"}</span> <Arrow/> {stepName(edge.to)}</li>)}</ul>
          </div>}
        </li>)}
      </ol>
    </details>
  </>);
}

/** "the tuck step", but "step 2" and not "the step 2 step". */
const theStep = (id: string) => /^step\b/iu.test(stepName(id)) ? stepName(id).toLowerCase() : `the ${stepName(id).toLowerCase()} step`;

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
        <summary><span><span className="eyebrow">Human review</span><h2 id="review-heading">{issues.length ? "Release checks" : "Ready to release"}</h2></span>
          {structuralBlockers && <span className="lang-chip"><Icon name="lock" />Locked</span>}</summary>
        <p className="field-note">Review the exact source and translated steps, including quantities, direction, negation and branch conditions. Each decision applies to this draft revision.</p>
        <EvidenceComparison graph={project.draft} confirmed={!unconfirmed} locked={structuralBlockers} onConfirm={() => onReview("structure")} />
        <div className="review-actions">
          <div><p><span className={"review-marker "+(project.review.source?"review-done":"")}>{project.review.source?<Icon name="check"/>:"1"}</span> Teacher’s source</p><button type="button" data-testid="review-source" className={next("source") ? "btn primary" : "btn secondary"}
            disabled={structuralBlockers || unconfirmed || !!project.review.source} onClick={() => onReview("source")}>{project.review.source ? "Source verified" : "Verify source"}</button></div>
          <div><p><span className={"review-marker "+(project.review.translation?"review-done":"")}>{project.review.translation?<Icon name="check"/>:"2"}</span> Learner translation</p><button type="button" data-testid="review-translation" className={next("translation") ? "btn primary" : "btn secondary"}
            disabled={structuralBlockers || unconfirmed || !!project.review.translation} onClick={() => onReview("translation")}>{project.review.translation ? "Translation verified" : "Verify translation"}</button></div>
        </div>
        <div className="publish-box">
          <p className="eyebrow">{released ? `Release v${latest!.version} is live` : "Publish a reviewed release"}</p>
          {issues.length > 0 && !released && <ul className="blocker-list" aria-label="Release blockers">
            {issues.map((issue, index) => <li key={index}>{issue.message}</li>)}
          </ul>}
          {/* Nothing new to publish until the draft changes, so the button waits out of sight. */}
          <button type="button" data-testid="publish" className="btn primary" disabled={issues.length > 0} hidden={released}
            onClick={onPublish}>Publish v{version} <Arrow /></button>
          {latest && <button type="button" className={released ? "btn primary" : "text-button"} onClick={() => onLearn(latest.version)}>Open v{latest.version} in Learn <Arrow /></button>}
        </div>
      </details>
    </section>
  );
}

export default function Debug({ project, selected, issues, onSelect, onSaveCue, onSaveTranslation, onReview, onPublish, onLearn }: Props) {
  const graph = project.draft;
  const outside = useOutsideReview(graph);
  const segment = graph.segments.find((item) => item.id === selected?.anchor?.segmentId);
  const blockers = releaseIssues(project);
  const blocked = (code: string) => blockers.some(issue => issue.code === code);
  const latest = project.releases.at(-1);
  const first = issues[0];
  const report = latest && project.reports.findLast(item => item.version === latest.version);
  const stuck = !first && blocked("ALREADY_RELEASED") ? report : undefined;
  // One problem at a time, in the order the release gate will ask for them.
  let state: OrbState = "idle";
  let line: string;
  if (first) line = first.code === "missing_cue" && first.nodeId
    ? `${theStep(first.nodeId).replace(/^./u, letter => letter.toUpperCase())} has no visible cue. What should the learner see?`
    : `${first.message} Fix this before release.`;
  // A stuck learner is work to do, not a finished state: no tick, and the question comes first.
  else if (stuck) line = `A learner got stuck on ${stepName(stuck.nodeId).toLowerCase()} in v${stuck.version}. Read the question, then sharpen the cue.`;
  else if (blocked("ALREADY_RELEASED")) {
    state = "done";
    line = `v${latest!.version} is released. Open it in Learn, or edit a step to start the next one.`;
  }
  else if (blocked("STRUCTURE_REVIEW_REQUIRED")) line = graph.repaired
    ? "Sarvam’s steps had a fault, so I laid them out in the order you spoke. Read the note under Release checks and confirm it."
    : "Some of your words are in no step. Read the note under Release checks and confirm it.";
  else if (blocked("SOURCE_REVIEW_REQUIRED")) line = "Every step has something to look for. Read the teacher’s words, then verify the source.";
  else if (blocked("TRANSLATION_REVIEW_REQUIRED")) line = "Source verified. Now read the learner wording, then verify the translation.";
  else line = `Both languages are reviewed. Release v${(latest?.version ?? 0) + 1} when you are ready.`;
  const gate = [
    { label: "Cues", done: !issues.length },
    { label: "Source", done: !blocked("SOURCE_REVIEW_REQUIRED") },
    { label: "Translation", done: !blocked("TRANSLATION_REVIEW_REQUIRED") },
    { label: "Release", done: blocked("ALREADY_RELEASED") },
  ];
  const current = gate.findIndex(item => !item.done);
  return <>
    <Say state={state} line={line} />
    <Rail>
      <ol className="gate" aria-label="Release gate">
        {gate.map((item, index) => <li key={item.label} className={item.done ? "done" : index === current ? "current" : ""}>
          <span className="gate-mark">{item.done ? <Icon name="check" /> : index + 1}</span>{item.label}
          <span className="sr-only">{item.done ? ", done" : index === current ? ", next" : ""}</span>
        </li>)}
      </ol>
      {first?.nodeId && first.nodeId !== selected?.id && <button type="button" className="btn secondary" onClick={() => onSelect(first.nodeId!)}>Show {theStep(first.nodeId)} <Arrow /></button>}
    </Rail>
    <div className={issues.length || stuck ? "surface debug-surface" : "surface debug-surface review-first"}>
      <div className="panel-stack">
        <section className="panel editor-panel" aria-labelledby="editor-heading">
          <header className="panel-head"><div><p className="eyebrow">Draft editor</p><h2 id="editor-heading">Inspect a step</h2></div>
          <label className="field step-picker"><span className="picker-label">Step to edit</span>
            <select value={selected?.id ?? ""} data-testid="edit-node" onChange={(event) => onSelect(event.target.value)}>
              {graph.nodes.map((node, index) => <option key={`${node.id}-${index}`} value={node.id}>{stepName(node.id)} · {node.kind}</option>)}
            </select>
          </label></header>
          {graph.repaired && <p className="field-note" data-testid="repaired-label"><span className="lang-chip">Repaired</span> Sarvam’s proposal had a fault. These steps are in the order you spoke, with no branches.</p>}
          <OutsideReview look={outside} />
          {selected && <>
            <div className="step-evidence">
              <div className="evidence-language original-evidence"><span className="eyebrow">{languageName(graph.sourceLanguage)} · source anchor {selected.anchor?.segmentId && <>· <code>{selected.anchor.segmentId}</code></>}</span>
              <p lang={htmlLanguageTag(graph.sourceLanguage)}>{segment
                ? <SourceQuote text={segment.text} quote={selected.anchor?.quote} />
                : selected.instruction || "Source anchor needed"}</p></div>
              <div className="evidence-language learner-evidence"><span className="eyebrow">{languageName(graph.targetLanguage)} · learner instruction</span>
              <p lang={htmlLanguageTag(graph.targetLanguage)}>{selected.translation || "Translation needed"}</p></div>
            </div>
            <CueEditor key={JSON.stringify([selected.id, selected.cueAnchor, selected.cue])} graph={graph} node={selected}
              needed={issues.some(issue => issue.nodeId === selected.id && issue.code === "missing_cue")} onSave={onSaveCue} />
            <TranslationEditor key={JSON.stringify([selected.id, selected.translation])} node={selected} language={graph.targetLanguage} onSave={onSaveTranslation} />
          </>}
        </section>
        {project.reports.length > 0 && <section className={stuck ? "panel quiet report-first" : "panel quiet"} aria-labelledby="reports-heading">
          <header className="panel-head"><div><p className="eyebrow">Learner feedback</p><h2 id="reports-heading">Stuck reports</h2></div></header>
          <ul className="reports">{project.reports.map((report, index) => {
            const exists = graph.nodes.some((node) => node.id === report.nodeId);
            return <li key={index}>
              <span className="meta">v{report.version} · {stepName(report.nodeId)}</span><p>{report.message}</p>
              <button type="button" className="text-button" data-testid={`edit-report-${index}`} disabled={!exists}
                onClick={() => onSelect(report.nodeId)}>{exists ? "Edit reported step" : "Step absent from draft"} <Arrow /></button>
            </li>;
          })}</ul>
        </section>}
      </div>
      {outside.result && <OutsideSuggestions graph={graph} result={outside.result} onSelect={onSelect} />}
      <aside className="panel-stack" aria-label="Diagnostics and release checks">
        <ReviewPanel project={project} onReview={onReview} onPublish={onPublish} onLearn={onLearn} />
        <section className={`panel quiet diagnostics ${issues.length ? "has-issues" : "checks-clear"}`} aria-labelledby="diagnostics-heading">
          {/* A missing cue is already the agent's sentence and the form in front of you; other findings open on their own. */}
          <details className="disclosure fold" open={issues.some(issue => issue.code !== "missing_cue")}>
            <summary><span><span className="eyebrow">Graph validator</span><h2 id="diagnostics-heading">Diagnostics</h2></span>
              <span className="count-chip" data-testid="issue-count">{issues.length}</span></summary>
            {issues.length ? <ul className="issue-list">{issues.map((issue, index) => <li key={index}>
              <div className="issue-code"><code>{issue.code}</code>{issue.nodeId && <span>{issue.nodeId}</span>}</div>
              <p>{issue.message}</p>
              <span className="meta">Field · {issue.field}</span>
              {issue.nodeId && <button className="text-button" type="button" data-testid={`issue-${index}`}
                onClick={() => onSelect(issue.nodeId!)}>Inspect step <Arrow /></button>}
            </li>)}</ul> : <p className="no-issues">All structural checks pass.</p>}
          </details>
        </section>
      </aside>
    </div>
  </>;
}
