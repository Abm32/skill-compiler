import { htmlLanguageTag } from "../../src/languages";
import type { Graph, validateGraph } from "../../src/graph";
import { Arrow, SourceQuote, includesSampleSource, languageName, stepName } from "./common";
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

export default function Teach({ graph, selected, issues, onSelect, onDebug, onDraft }: Props) {
  const source = languageName(graph.sourceLanguage);
  const target = languageName(graph.targetLanguage);
  const anchors = graph.segments.filter(segment => segment.id === selected?.anchor?.segmentId);
  const exactSource = selected?.anchor?.quote.trim() && anchors.length === 1 && anchors[0]!.text.includes(selected.anchor.quote) ? selected.anchor.quote : null;
  return (
    <div className="workspace-grid teach-grid">
      <aside className="panel-stack map-column" aria-label="Procedure map">
        <ProcedureMap graph={graph} selected={selected} issues={issues} onSelect={onSelect} />

      </aside>
      <div className="panel-stack">
        {selected && <section className="panel selected-panel" aria-labelledby="selected-heading">
          <header className="panel-head inspector-head"><div><p className="eyebrow">Step inspector</p><h2 id="selected-heading">{stepName(selected.id)}</h2></div><span className="lang-chip">{target}</span></header>
          <p className="instruction-preview" lang={htmlLanguageTag(graph.targetLanguage)}>{selected.translation || "Translation needed"}</p>
          <div className="preview-source"><span className="eyebrow">{source} · source phrase {selected.anchor?.segmentId && <code>{selected.anchor.segmentId}</code>}</span>{exactSource ? <p lang={htmlLanguageTag(graph.sourceLanguage)}><mark>{exactSource}</mark></p> : <p className="field-note">Source evidence needs review.</p>}</div>
          {selected.cue ? <p className="cue-line" lang={htmlLanguageTag(graph.targetLanguage)}>{selected.cue}</p> : issues.some(issue => issue.nodeId === selected.id && issue.code === "missing_cue") ? <p className="missing-cue">An observable cue is missing. Ask the teacher what the learner should look for.</p> : null}
          <button type="button" className={issues.some(issue => issue.nodeId === selected.id) ? "btn primary" : "btn secondary"} onClick={() => onDebug(selected.id)}>Inspect this step <Arrow /></button>
        </section>}
        <section className="panel transcript" aria-labelledby="transcript-heading">
          <header className="panel-head">
            <div><p className="eyebrow">Teacher evidence</p><h2 id="transcript-heading">Source transcript</h2></div>
            <span className="lang-chip">{source}</span>
          </header>
          <p className="panel-intro">{includesSampleSource(graph)
            ? "This synthetic lesson uses an empty paper parcel. Practice translations are example wording, not independently language-reviewed. Select a step in the map to find its source words."
            : "Select a step in the map to find the teacher’s original words."}</p>
          <ol className="segment-list">
            {graph.segments.map((segment, index) => {
              const anchor = [selected?.anchor, selected?.cueAnchor]
                .find((item) => item?.segmentId === segment.id);
              return (
                <li className={anchor ? "segment active-segment" : "segment"} key={`${segment.id}-${index}`}>
                  <div className="segment-heading"><code>{segment.id}</code>{anchor && <span>Selected evidence</span>}</div>
                  <p lang={htmlLanguageTag(graph.sourceLanguage)}><SourceQuote text={segment.text} quote={anchor?.quote} /></p>
                </li>
              );
            })}
          </ol>
          {!graph.segments.length && <p className="muted">This draft has no source segments.</p>}
        </section>
        <LiveCompiler onDraft={onDraft} />
      </div>

    </div>
  );
}
