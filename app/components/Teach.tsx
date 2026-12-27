import { htmlLanguageTag } from "../../src/languages";
import type { Graph, validateGraph } from "../../src/graph";
import { Arrow, countWord, includesSampleSource, languageName, stepLabel } from "./common";
import ProcedureMap from "./ProcedureMap";
import LiveCompiler from "./LiveCompiler";

type Props = {
  graph: Graph;
  issues: ReturnType<typeof validateGraph>;
  onDebug: (id?: string) => void;
  onDraft: (payload:unknown)=>boolean;
};

/** What the agent says about a draft. It reports what the validator really found, never a guess. */
export function teachLine(graph: Graph, issues: Props["issues"]) {
  const missing = issues.filter(issue => issue.code === "missing_cue").length;
  const found = missing ? `${countWord(missing).replace(/^./u, first => first.toUpperCase())} ${missing === 1 ? "step does" : "steps do"} not say what to look for.`
    : issues.length ? `${countWord(issues.length).replace(/^./u, first => first.toUpperCase())} ${issues.length === 1 ? "thing needs" : "things need"} fixing before a learner can use it.`
    : "Every step says what to look for.";
  return `${includesSampleSource(graph) ? "This is a sample lesson" : "Here is your lesson"}, ${languageName(graph.sourceLanguage)} to ${languageName(graph.targetLanguage)}. ${found}`;
}

/** The first screen: the lesson as a numbered list a person can read, and one thing to press. */
export default function Teach({ graph, issues, onDebug, onDraft }: Props) {
  const source = htmlLanguageTag(graph.sourceLanguage);
  const target = htmlLanguageTag(graph.targetLanguage);
  const sample = includesSampleSource(graph);
  const flagged = (id: string) => issues.some(issue => issue.nodeId === id);
  return <>
    <LiveCompiler onDraft={onDraft} sample={sample} line={teachLine(graph, issues)}
      debugLabel={issues.length ? "Fix it" : "Check the lesson"}
      onDebug={() => onDebug(issues.find(issue => issue.nodeId)?.nodeId)} />
    <div className="surface teach-surface">
      <section className="panel steps-panel" aria-labelledby="steps-heading">
        <header className="panel-head">
          <div><p className="eyebrow">{sample ? "Sample lesson" : "Your lesson"}</p><h2 id="steps-heading">The steps</h2></div>
          <span className="meta">Tap a step to change it</span>
        </header>
        <ol className="step-list">
          {graph.nodes.map((node, index) => {
            const needs = flagged(node.id);
            const ways = node.kind === "choice" ? graph.edges.filter(edge => edge.from === node.id) : [];
            return <li key={`${node.id}-${index}`}>
              <button type="button" className={needs ? "step-row needs" : "step-row"} data-testid={`step-${node.id}`} onClick={() => onDebug(node.id)}>
                <span className="step-num" aria-hidden="true">{index + 1}</span>
                <span className="step-copy">
                  <span className="sr-only">Step {index + 1}. </span>
                  <span className="step-text" lang={target}>{node.translation || "No words for the learner yet"}</span>
                  {node.anchor?.quote && <span className="step-said"><span className="step-tag">You said</span> <span lang={source}>{node.anchor.quote}</span></span>}
                  {node.cue && <span className="step-look"><span className="step-tag">Look for</span> <span lang={target}>{node.cue}</span></span>}
                  {ways.map((edge, way) => <span className="step-said" key={way}><span className="step-tag">If</span> <span lang={target}>{edge.label || "(no name)"}</span> <Arrow /> {stepLabel(graph, edge.to).toLowerCase()}</span>)}
                  {needs && <span className="step-need">{node.cue ? "Needs fixing" : "Needs your answer: what should the learner look for?"}</span>}
                </span>
                <Arrow />
              </button>
            </li>;
          })}
        </ol>
        {sample && <p className="field-note">This sample is made up: folding an empty paper parcel. Its wording has not been checked by a language expert.</p>}
      </section>
      <details className="panel quiet disclosure fold">
        <summary><span><h2>See the lesson as a map</h2></span></summary>
        <ProcedureMap graph={graph} issues={issues} onSelect={onDebug} />
      </details>
      <details className="panel quiet disclosure fold transcript">
        <summary><span><h2>Everything you said</h2></span><span className="lang-chip">{languageName(graph.sourceLanguage)}</span></summary>
        <ol className="segment-list">
          {graph.segments.map((segment, index) => <li className="segment" key={`${segment.id}-${index}`}><p lang={source}>{segment.text}</p></li>)}
        </ol>
        {!graph.segments.length && <p className="muted">This lesson has no words from the teacher yet.</p>}
      </details>
    </div>
  </>;
}
