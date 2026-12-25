import { htmlLanguageTag } from "../../src/languages";
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { graphRevision, type Graph, type validateGraph } from "../../src/graph";
import { isStaleReview, type TeacherQaAvailability, type TeacherQaCandidate, type TeacherQaResult } from "../../src/labs/teacher-qa";
import { releaseIssues, type Project } from "../../src/project";
import { exampleCorrectionFor } from "../../src/fixture";
import { Rail, Say, type OrbState } from "./Agent";
import { Arrow, Icon, SourceQuote, includesSampleSource, languageName, stepName } from "./common";
import type { Step } from "./common";
import { labStatus, localRequest } from "./local-client";

type Props = {
  project: Project;
  selected?: Step;
  issues: ReturnType<typeof validateGraph>;
  onSelect: (id: string) => void;
  onSaveCue: (id: string, source: string, translation: string) => void;
  onSaveTranslation: (id: string, translation: string) => void;
  onReview: (kind: "source" | "translation") => void;
  onPublish: () => void;
  onLearn: (version: number) => void;
  onProblem: (text: string) => void;
};

/** Bring a panel under the header, unless its top is already comfortably on screen. */
function bringIntoView(panel: HTMLElement | null) {
  const top = panel?.getBoundingClientRect().top ?? 0;
  if (top < 0 || top > innerHeight * .4) panel?.scrollIntoView({ block: "start", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
}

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

function EvidenceComparison({ graph }: { graph: Graph }) {
  return (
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
  );
}

function ReviewPanel({ project, onReview, onPublish, onLearn }: Pick<Props, "project" | "onReview" | "onPublish" | "onLearn">) {
  const issues = releaseIssues(project);
  const structuralBlockers = issues.some(issue => !["SOURCE_REVIEW_REQUIRED", "TRANSLATION_REVIEW_REQUIRED", "ALREADY_RELEASED"].includes(issue.code));
  const latest = project.releases[project.releases.length - 1];
  const version = (latest?.version ?? 0) + 1;
  const released = issues.some(issue => issue.code === "ALREADY_RELEASED");
  // Whenever a saved change makes source review the next thing to do, bring it into view (a frame later, once the agent's new sentence has settled the layout).
  const panel = useRef<HTMLElement>(null);
  const awaiting = !structuralBlockers && !released && !project.review.source;
  const wasAwaiting = useRef(awaiting);
  useEffect(() => {
    // Only when the top of the panel, where the review buttons are, is not already on screen.
    if (awaiting && !wasAwaiting.current) requestAnimationFrame(() => bringIntoView(panel.current));
    wasAwaiting.current = awaiting;
  }, [awaiting]);
  // Only the next thing to do is dressed as the primary action.
  const next = (kind: "source" | "translation") => !structuralBlockers && !project.review[kind] && (kind === "source" || !!project.review.source);
  return (
    <section ref={panel} className={issues.length ? "panel review-panel" : "panel review-panel ready"} aria-labelledby="review-heading">
      {/* Review stays folded until the draft itself is sound, so there is one thing to do at a time. */}
      <details className="disclosure fold" open={!structuralBlockers}>
        <summary><span><span className="eyebrow">Human review</span><h2 id="review-heading">{issues.length ? "Release checks" : "Ready to release"}</h2></span>
          {structuralBlockers && <span className="lang-chip"><Icon name="lock" />Locked</span>}</summary>
        <p className="field-note">Review the exact source and translated steps, including quantities, direction, negation and branch conditions. Each decision applies to this draft revision.</p>
        <EvidenceComparison graph={project.draft} />
        <div className="review-actions">
          <div><p><span className={"review-marker "+(project.review.source?"review-done":"")}>{project.review.source?<Icon name="check"/>:"1"}</span> Teacher’s source</p><button type="button" data-testid="review-source" className={next("source") ? "btn primary" : "btn secondary"}
            disabled={structuralBlockers || !!project.review.source} onClick={() => onReview("source")}>{project.review.source ? "Source verified" : "Verify source"}</button></div>
          <div><p><span className={"review-marker "+(project.review.translation?"review-done":"")}>{project.review.translation?<Icon name="check"/>:"2"}</span> Learner translation</p><button type="button" data-testid="review-translation" className={next("translation") ? "btn primary" : "btn secondary"}
            disabled={structuralBlockers || !!project.review.translation} onClick={() => onReview("translation")}>{project.review.translation ? "Translation verified" : "Verify translation"}</button></div>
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

type DraftReview =
  | { phase: "idle" | "consent" | "discarded" }
  | { phase: "running"; revision: string }
  | { phase: "result"; result: TeacherQaResult };

const reviewUnavailable: Record<Exclude<TeacherQaAvailability, "available"> | "offline", string> = {
  offline: "Runs only on the private local operator",
  refused: "Not available on the shared demo: no known price",
  not_configured: "Private operator has no reviewer agent configured",
};

/**
 * "Review draft": one consented request to an independent reviewer agent. Its reply only ever points at places
 * in this exact draft revision; a changed draft discards it, and nothing here can edit or approve a lesson.
 */
function useDraftReview(graph: Graph, onProblem: Props["onProblem"]) {
  const [availability, setAvailability] = useState<TeacherQaAvailability | "offline">("offline");
  const [review, setReview] = useState<DraftReview>({ phase: "idle" });
  const [agreedTo, setAgreedTo] = useState<string>();
  const [failed, setFailed] = useState(false);
  const request = useRef<AbortController | null>(null);
  const revision = useMemo(() => graphRevision(graph), [graph]);
  useEffect(() => {
    let mounted = true;
    void labStatus().then(status => { if (mounted) setAvailability(status?.teacherQa ?? "offline"); });
    return () => { mounted = false; request.current?.abort(); };
  }, []);
  // The draft moved on under a running or finished review: its suggestions no longer describe what is on screen.
  // It stays discarded even if a later edit happens to restore the same words.
  const stale = review.phase === "running" ? review.revision !== revision
    : review.phase === "result" && isStaleReview(review.result, graph);
  useEffect(() => {
    if (!stale) return;
    request.current?.abort();
    setReview({ phase: "discarded" });
  }, [stale]);
  const discarded = stale || review.phase === "discarded";
  // The orb shows the failure for a moment, then is ready again.
  useEffect(() => {
    if (!failed) return;
    const timer = setTimeout(() => setFailed(false), 1800);
    return () => clearTimeout(timer);
  }, [failed]);
  async function send() {
    if (availability !== "available" || agreedTo !== revision || request.current) return;
    const current = new AbortController();
    request.current = current;
    setAgreedTo(undefined);
    setFailed(false);
    setReview({ phase: "running", revision });
    try {
      const response = await localRequest("lab", { kind: "teacher-qa", consent: true, graph }, current.signal);
      const result = await response.json() as TeacherQaResult;
      if (current.signal.aborted) return;
      if (typeof result.graphRevision !== "string" || !Array.isArray(result.candidates)) throw new Error("The reviewer sent an unreadable reply.");
      setReview({ phase: "result", result });
    } catch (error) {
      if (current.signal.aborted) return;
      setReview({ phase: "idle" });
      setFailed(true);
      onProblem(error instanceof Error ? error.message : "The review did not run.");
    } finally {
      if (request.current === current) request.current = null;
    }
  }
  return {
    availability, failed, discarded,
    phase: discarded ? "idle" as const : review.phase,
    result: review.phase === "result" && !stale ? review.result : undefined,
    agreed: agreedTo === revision,
    agree: (yes: boolean) => setAgreedTo(yes ? revision : undefined),
    toggle: () => setReview(now => now.phase === "consent" ? { phase: "idle" } : { phase: "consent" }),
    send,
    cancel: () => { request.current?.abort(); setReview({ phase: "idle" }); },
  };
}

/** The quiet entry point beside the step inspector. Only a reachable, configured private operator makes it a button. */
function ReviewDraft({ look }: { look: ReturnType<typeof useDraftReview> }) {
  const running = look.phase === "running";
  const opener = useRef<HTMLButtonElement>(null);
  const wasRunning = useRef(false);
  // When the Cancel control leaves with the request, keyboard focus returns to where the review was started.
  useEffect(() => {
    if (wasRunning.current && !running && document.activeElement === document.body) opener.current?.focus({ preventScroll: true });
    wasRunning.current = running;
  }, [running]);
  if (look.availability !== "available") return <p className="second-look-off"><b>Review draft</b> {reviewUnavailable[look.availability]}</p>;
  return (
    <div className="second-look">
      {running ? <div className="second-look-row">
        <button type="button" className="btn secondary" autoFocus onClick={look.cancel}>Cancel review</button>
        <p className="field-note">The draft is with the reviewer. Editing it now discards the review.</p>
      </div> : <div className="second-look-row">
        <button ref={opener} type="button" className="btn secondary" aria-expanded={look.phase === "consent"} aria-controls="review-consent"
          onClick={look.toggle}>Review draft</button>
        <p className="field-note">An independent reviewer agent reads the draft and may point at up to three places worth a second look. It cannot change or approve anything.</p>
      </div>}
      {look.phase === "consent" && <form id="review-consent" className="second-look-consent" onSubmit={(event) => { event.preventDefault(); void look.send(); }}>
        <label className="consent"><input type="checkbox" autoFocus checked={look.agreed} onChange={(event) => look.agree(event.target.checked)} />
          I have permission to send this draft to Sarvam and understand it is cloud-processed. Suggestions are for review.</label>
        <button type="submit" className="btn secondary" disabled={!look.agreed}>Send draft to reviewer</button>
      </form>}
      <p role="status" className="second-look-status">{look.discarded ? "The draft changed, so the earlier review was discarded."
        : look.result ? "Review finished. See Reviewer suggestions." : ""}</p>
    </div>
  );
}

/** The step a suggestion talks about: one anchored to its segment, preferring the anchor that shares the quoted words. */
function stepFor(graph: Graph, { segmentId, quote }: TeacherQaCandidate) {
  const anchors = (node: Step) => [node.anchor, node.cueAnchor].filter(anchor => anchor?.segmentId === segmentId);
  const onSegment = graph.nodes.filter(node => anchors(node).length);
  return onSegment.find(node => anchors(node).some(anchor => anchor!.quote.includes(quote) || quote.includes(anchor!.quote))) ?? onSegment[0];
}

function ReviewerSuggestions({ graph, result, onSelect }: { graph: Graph; result: TeacherQaResult; onSelect: Props["onSelect"] }) {
  const panel = useRef<HTMLElement>(null);
  useEffect(() => { requestAnimationFrame(() => bringIntoView(panel.current)); }, []);
  const dropped = Object.values(result.rejected ?? {}).reduce((sum, count) => sum + count, 0);
  const mismatched = (result.rejected?.quote_not_in_segment ?? 0) + (result.rejected?.unknown_segment ?? 0);
  return (
    <section ref={panel} className="panel quiet reviewer-panel" aria-labelledby="reviewer-heading">
      <header className="panel-head"><div><p className="eyebrow">Independent reviewer</p><h2 id="reviewer-heading">Reviewer suggestions</h2></div></header>
      {result.candidates.length ? <ol className="suggestions">{result.candidates.map((candidate, index) => {
        const segment = graph.segments.find(item => item.id === candidate.segmentId);
        const node = stepFor(graph, candidate);
        return <li key={index}>
          <p className="concern">{candidate.concern}</p>
          <span className="meta">{node ? stepName(node.id) : "No step uses this segment"} · <code>{candidate.segmentId}</code></span>
          <p className="suggestion-source" lang={htmlLanguageTag(graph.sourceLanguage)}><SourceQuote text={segment?.text ?? candidate.quote} quote={candidate.quote} /></p>
          <button type="button" className="text-button" data-testid={`inspect-suggestion-${index}`} disabled={!node}
            onClick={() => { onSelect(node!.id); bringIntoView(document.querySelector<HTMLElement>(".editor-panel")); }}>Inspect this step <Arrow /></button>
        </li>;
      })}</ol> : <p className="no-suggestions">The reviewer raised nothing it could tie to the teacher’s exact words.{result.reason && " Its reply was " + (result.reason === "empty_reply" ? "empty." : "not a list of suggestions.")}</p>}
      <p className="field-note">Suggestions only. No lesson has changed.</p>
      {dropped > 0 && <p className="field-note">{dropped} {dropped === 1 ? "suggestion was" : "suggestions were"} discarded because {mismatched === dropped
        ? (dropped === 1 ? "its quote" : "their quotes") + " did not match the draft."
        : "the quotes did not match the draft, or the items were malformed, repeated or over the limit of three."}</p>}
    </section>
  );
}

export default function Debug({ project, selected, issues, onSelect, onSaveCue, onSaveTranslation, onReview, onPublish, onLearn, onProblem }: Props) {
  const graph = project.draft;
  const look = useDraftReview(graph, onProblem);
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
    ? `The ${stepName(first.nodeId).toLowerCase()} step has no visible cue. What should the learner see?`
    : `${first.message} Fix this before release.`;
  // A stuck learner is work to do, not a finished state: no tick, and the question comes first.
  else if (stuck) line = `A learner got stuck on ${stepName(stuck.nodeId).toLowerCase()} in v${stuck.version}. Read the question, then sharpen the cue.`;
  else if (blocked("ALREADY_RELEASED")) {
    state = "done";
    line = `v${latest!.version} is released. Open it in Learn, or edit a step to start the next one.`;
  }
  else if (blocked("SOURCE_REVIEW_REQUIRED")) line = "Every step has something to look for. Read the teacher’s words, then verify the source.";
  else if (blocked("TRANSLATION_REVIEW_REQUIRED")) line = "Source verified. Now read the learner wording, then verify the translation.";
  else line = `Both languages are reviewed. Release v${(latest?.version ?? 0) + 1} when you are ready.`;
  // Only while a request is really in flight; a failed one shows on the orb for a moment and the stage's own sentence stays.
  if (look.phase === "running") {
    state = "thinking";
    line = "An independent reviewer is reading the draft.";
  } else if (look.failed) state = "error";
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
      {first?.nodeId && first.nodeId !== selected?.id && <button type="button" className="btn secondary" onClick={() => onSelect(first.nodeId!)}>Show the {stepName(first.nodeId).toLowerCase()} step <Arrow /></button>}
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
          <ReviewDraft look={look} />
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
      {look.result && <ReviewerSuggestions graph={graph} result={look.result} onSelect={onSelect} />}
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
