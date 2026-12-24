import type { Graph, validateGraph } from "../../src/graph";
import { Arrow, KindMark, SourceQuote, includesSampleSource, languageName, stepName } from "./common";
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
  return (
    <div className="workspace-grid">
      <div className="panel-stack">
        <section className="panel transcript" aria-labelledby="transcript-heading">
          <header className="panel-head">
            <div><p className="eyebrow">Teacher evidence</p><h2 id="transcript-heading">Source transcript</h2></div>
            <span className="lang-chip">{source}</span>
          </header>
          <p className="panel-intro">{includesSampleSource(graph)
            ? "This synthetic lesson uses an empty paper parcel. Select a step in the map to find its source words."
            : "Select a step in the map to find the teacher’s original words."}</p>
          <ol className="segment-list">
            {graph.segments.map((segment, index) => {
              const anchor = [selected?.anchor, selected?.cueAnchor]
                .find((item) => item?.segmentId === segment.id);
              return (
                <li className={anchor ? "segment active-segment" : "segment"} key={`${segment.id}-${index}`}>
                  <div className="segment-heading"><code>{segment.id}</code>{anchor && <span>Selected evidence</span>}</div>
                  <p lang={graph.sourceLanguage}><SourceQuote text={segment.text} quote={anchor?.quote} /></p>
                </li>
              );
            })}
          </ol>
          {!graph.segments.length && <p className="muted">This draft has no source segments.</p>}
        </section>
        <LiveCompiler onDraft={onDraft} />
      </div>
      <aside className="panel-stack" aria-label="Procedure map and selected step">
        <section className="panel map-panel" aria-labelledby="map-heading">
          <header className="panel-head">
            <div><p className="eyebrow">Compiled draft</p><h2 id="map-heading">Procedure map</h2></div>
            <span className="meta">{graph.nodes.length} steps</span>
          </header>
          <ol className="map-list">
            {graph.nodes.map((node, index) => {
              const outgoing = graph.edges.filter((edge) => edge.from === node.id);
              const hasIssue = issues.some((issue) => issue.nodeId === node.id);
              return (
                <li key={`${node.id}-${index}`}>
                  <button type="button" className="map-step" aria-pressed={node.id === selected?.id}
                    data-testid={`node-${node.id}`} onClick={() => onSelect(node.id)}>
                    <KindMark kind={node.kind} />
                    <span className="map-step-body">
                      <span className="step-title">{stepName(node.id)}<span className="step-kind">{node.kind}</span></span>
                      {outgoing.length > 0 && <span className="edge-list">
                        {outgoing.map((edge, edgeIndex) => <span key={edgeIndex}>
                          {outgoing.length > 1 && edge.label && <span>{edge.label} </span>}
                          <Arrow /> {stepName(edge.to)}
                        </span>)}
                      </span>}
                    </span>
                    {hasIssue && <span className="issue-dot" aria-label="Has a diagnostic">!</span>}
                  </button>
                </li>
              );
            })}
          </ol>
          {!graph.nodes.length && <p className="muted">This draft has no steps.</p>}
        </section>
        {selected && <section className="panel selected-panel" aria-labelledby="selected-heading">
          <p className="eyebrow">Selected step · {target}</p>
          <h2 id="selected-heading">{stepName(selected.id)}</h2>
          <p className="instruction-preview" lang={graph.targetLanguage}>{selected.translation || "Translation needed"}</p>
          {selected.cue && <p className="cue-line" lang={graph.targetLanguage}>{selected.cue}</p>}
          <button type="button" className="btn secondary" onClick={() => onDebug(selected.id)}>Inspect this step <Arrow /></button>
        </section>}
      </aside>
    </div>
  );
}
