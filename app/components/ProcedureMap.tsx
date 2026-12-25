import type { CSSProperties } from "react";
import { htmlLanguageTag } from "../../src/languages";
import type { Graph, Issue } from "../../src/graph";
import { layoutSkillMap } from "../../src/map-layout";
import { Arrow, KindMark, stepName } from "./common";
import type { Step } from "./common";

type Props = { graph: Graph; selected?: Step; issues: Issue[]; onSelect: (id: string) => void };

export default function ProcedureMap({ graph, selected, issues, onSelect }: Props) {
  const layout = layoutSkillMap(graph);
  const branches = graph.edges.filter(edge => edge.label.trim());
  const flagged = (id: string) => issues.some(issue => issue.nodeId === id);
  const nodeFor = (id: string) => graph.nodes.find(node => node.id === id)!;
  return <section className="panel map-panel" aria-labelledby="map-heading">
    <header className="panel-head">
      <div><p className="eyebrow">Lesson map</p><h2 id="map-heading">Procedure map</h2></div>
      <span className="meta">{graph.nodes.length} steps · {graph.edges.length} connections</span>
    </header>
    <div className="map-legend"><span><i className="legend-swatch normal"/>Instruction</span><span><i className="legend-swatch decision"/>Decision</span><span><i className="legend-swatch flagged"/>Needs review</span></div>
    {layout ? <div className="map-scroll">
      <div className="map-canvas" data-testid="visual-map" aria-label="Interactive procedure graph" role="group" style={{ height: layout.height }}>
        <svg aria-hidden="true" className="map-connections" viewBox={`0 0 ${layout.width} ${layout.height}`} preserveAspectRatio="none">
          <defs><marker id="skill-map-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse"><path d="M 0 0 L 10 5 L 0 10 z" fill="currentColor"/></marker></defs>
          {layout.edges.map((edge, index) => <path key={index} pathLength={1} style={{ "--i": index } as CSSProperties} className={edge.from === selected?.id || edge.to === selected?.id ? "edge-active" : ""} d={edge.path} markerEnd="url(#skill-map-arrow)" />)}
        </svg>
        {layout.nodes.map((position, order) => {
          const node = nodeFor(position.id);
          const hasIssue = flagged(node.id);
          return <button type="button" key={node.id} className={`graph-node ${hasIssue ? "node-flagged" : ""}`}
            aria-pressed={node.id === selected?.id} data-testid={`node-${node.id}`} data-tilt=""
            aria-label={stepName(node.id) + ", " + node.kind + (hasIssue ? ", needs review" : "")}
            title={node.id} onClick={() => onSelect(node.id)}
            style={{ "--i": order, left: position.x / layout.width * 100 + "%", top: position.y, width: layout.nodeWidth / layout.width * 100 + "%", height: layout.nodeHeight } as CSSProperties}>
            <KindMark kind={node.kind} />
            <span className="graph-node-copy"><span className="graph-node-title">{stepName(node.id)}</span><span className="step-kind">{hasIssue ? "Needs review" : node.kind}</span></span>
            {hasIssue && <span className="issue-dot" aria-hidden="true">!</span>}
          </button>;
        })}
      </div>
    </div> : <div data-testid="text-map">
      <p className="field-note">This draft is shown as a text map so every transition stays inspectable.</p>
      <ol className="map-list">
        {graph.nodes.map((node, index) => {
          const outgoing = graph.edges.filter(edge => edge.from === node.id);
          const hasIssue = flagged(node.id);
          return <li key={`${node.id}-${index}`}><button type="button" className="map-step" aria-pressed={node.id === selected?.id}
            data-testid={`node-${node.id}`} onClick={() => onSelect(node.id)}>
            <KindMark kind={node.kind} /><span className="map-step-body">
              <span className="step-title">{stepName(node.id)} <span className="step-kind">{node.kind}</span></span>
              {outgoing.length > 0 && <span className="edge-list">{outgoing.map((edge, i) => <span key={i}>{edge.label && <span lang={htmlLanguageTag(graph.targetLanguage)}>{edge.label} </span>}<Arrow /> {stepName(edge.to)}</span>)}</span>}
            </span>{hasIssue && <span className="issue-dot" aria-label="Has a diagnostic">!</span>}</button></li>;
        })}
      </ol>
    </div>}
    {branches.length > 0 && <div className="branch-summary">
      <p className="eyebrow">Decision routes</p>
      <ul>{branches.map((edge, index) => <li key={index}><strong>{stepName(edge.from)}</strong><span lang={htmlLanguageTag(graph.targetLanguage)}>{edge.label}</span><Arrow /><strong>{stepName(edge.to)}</strong></li>)}</ul>
    </div>}
  </section>;
}
