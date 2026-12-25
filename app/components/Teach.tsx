import { useEffect, useRef, useState } from "react";
import { htmlLanguageTag } from "../../src/languages";
import type { Graph, validateGraph } from "../../src/graph";
import { Arrow, Icon, SourceQuote, countWord, includesSampleSource, languageName, stepName } from "./common";
import ProcedureMap from "./ProcedureMap";
import type { Step } from "./common";
import LiveCompiler from "./LiveCompiler";

type Props = {
  graph: Graph;
  selected?: Step;
  issues: ReturnType<typeof validateGraph>;
  onSelect: (id: string) => void;
  onDebug: (id?: string) => void;
  onDraft: (payload:unknown)=>boolean;
};

/** What the agent says about a draft. It reports what the validator really found, never a guess. */
export function teachLine(graph: Graph, issues: Props["issues"]) {
  const missing = issues.filter(issue => issue.code === "missing_cue").length;
  const found = missing ? `I found ${countWord(missing)} ${missing === 1 ? "step" : "steps"} with nothing to look for.`
    : issues.length ? `I found ${countWord(issues.length)} ${issues.length === 1 ? "thing" : "things"} to fix before release.`
    : "Every step has something to look for.";
  return `Here is ${includesSampleSource(graph) ? "a sample lesson" : "your draft"}, ${languageName(graph.sourceLanguage)} to ${languageName(graph.targetLanguage)}. ${found}`;
}

export default function Teach({ graph, selected, issues, onSelect, onDebug, onDraft }: Props) {
  const source = languageName(graph.sourceLanguage);
  const target = languageName(graph.targetLanguage);
  const anchors = graph.segments.filter(segment => segment.id === selected?.anchor?.segmentId);
  const exactSource = selected?.anchor?.quote.trim() && anchors.length === 1 && anchors[0]!.text.includes(selected.anchor.quote) ? selected.anchor.quote : null;
  const sample = includesSampleSource(graph);
  const line = teachLine(graph, issues);
  // The transcript shows the selected step's own words first; the rest is one tap away.
  const [all, setAll] = useState(false);
  const linked = (segment: Graph["segments"][number]) => [selected?.anchor, selected?.cueAnchor].find(item => item?.segmentId === segment.id);
  const own = graph.segments.filter(linked);
  const segments = all || !own.length ? graph.segments : own;

  // On a phone the step details are a bottom sheet that opens when a step is chosen.
  const [sheet, setSheet] = useState(false);
  const details = useRef<HTMLElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  function select(id: string) {
    onSelect(id);
    if (!matchMedia("(max-width: 899px)").matches) return;
    opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setSheet(true);
  }
  useEffect(() => {
    if (!sheet) return;
    details.current?.focus({ preventScroll: true });
    const key = (event: KeyboardEvent) => { if (event.key === "Escape") { setSheet(false); opener.current?.focus(); } };
    const outside = (event: PointerEvent) => {
      const target = event.target as Element;
      if (!details.current?.contains(target) && !target.closest?.(".graph-node, .map-step")) setSheet(false);
    };
    document.addEventListener("keydown", key);
    document.addEventListener("pointerdown", outside);
    return () => { document.removeEventListener("keydown", key); document.removeEventListener("pointerdown", outside); };
  }, [sheet]);

  return <>
    <LiveCompiler onDraft={onDraft} sample={sample} line={line}
      debugLabel={issues.length ? "Fix it in Debug" : "Review it in Debug"}
      onDebug={() => onDebug(issues.find(issue => issue.nodeId)?.nodeId)} />
    <div className="surface teach-surface">
      <div className="map-column">
        <ProcedureMap graph={graph} selected={selected} issues={issues} onSelect={select} />
      </div>
      <aside ref={details} tabIndex={-1} className={sheet ? "step-sheet open" : "step-sheet"} aria-label="Step details">
        <button type="button" className="icon-button sheet-close" aria-label="Close step details" onClick={() => { setSheet(false); opener.current?.focus(); }}><Icon name="close" /></button>
        {selected && <section className="panel selected-panel" aria-labelledby="selected-heading">
          <header className="panel-head inspector-head"><div><p className="eyebrow">Step inspector</p><h2 id="selected-heading">{stepName(selected.id)}</h2></div><span className="lang-chip">{target}</span></header>
          <p className="instruction-preview" lang={htmlLanguageTag(graph.targetLanguage)}>{selected.translation || "Translation needed"}</p>
          <div className="preview-source"><span className="eyebrow">{source} · source phrase {selected.anchor?.segmentId && <code>{selected.anchor.segmentId}</code>}</span>{exactSource ? <p lang={htmlLanguageTag(graph.sourceLanguage)}><mark>{exactSource}</mark></p> : <p className="field-note">Source evidence needs review.</p>}</div>
          {selected.cue ? <p className="cue-line" lang={htmlLanguageTag(graph.targetLanguage)}>{selected.cue}</p> : issues.some(issue => issue.nodeId === selected.id && issue.code === "missing_cue") ? <p className="missing-cue">An observable cue is missing. Ask the teacher what the learner should look for.</p> : null}
          {/* The agent's own button is the one primary action; in the phone sheet this button takes that role. */}
          <button type="button" className={sheet && issues.some(issue => issue.nodeId === selected.id) ? "btn primary" : "btn secondary"} onClick={() => onDebug(selected.id)}>Inspect this step <Arrow /></button>
        </section>}
        <section className="panel quiet transcript" aria-labelledby="transcript-heading">
          <header className="panel-head">
            <div><p className="eyebrow">Teacher evidence</p><h2 id="transcript-heading">Source transcript</h2></div>
            <span className="lang-chip">{source}</span>
          </header>
          <p className="panel-intro">{sample
            ? "This synthetic lesson uses an empty paper parcel. Practice translations are example wording, not independently language-reviewed. Select a step in the map to find its source words."
            : "Select a step in the map to find the teacher’s original words."}</p>
          <ol className="segment-list">
            {segments.map((segment, index) => {
              const anchor = linked(segment);
              return (
                <li className={anchor ? "segment active-segment" : "segment"} key={`${segment.id}-${index}`}>
                  <div className="segment-heading"><code>{segment.id}</code>{anchor && <span>Selected evidence</span>}</div>
                  <p lang={htmlLanguageTag(graph.sourceLanguage)}><SourceQuote text={segment.text} quote={anchor?.quote} /></p>
                </li>
              );
            })}
          </ol>
          {own.length > 0 && own.length < graph.segments.length && <button type="button" className="text-button" aria-expanded={all} onClick={() => setAll(!all)}>{all ? "Show selected only" : `Show all ${graph.segments.length} segments`}</button>}
          {!graph.segments.length && <p className="muted">This draft has no source segments.</p>}
        </section>
      </aside>
    </div>
  </>;
}
