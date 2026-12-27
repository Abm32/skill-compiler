import { flushSync } from "react-dom";
import type { Graph } from "../../src/graph";
import { createProject } from "../../src/project";
import { studioLanguages } from "../../src/languages";

export type Step = Graph["nodes"][number];
export type Segment = Graph["segments"][number];
export type Mode = "Teach" | "Debug" | "Learn";

const sample = createProject().draft;

export function includesSampleSource(graph: Graph) {
  return graph.sourceLanguage === sample.sourceLanguage
    && graph.segments.length >= sample.segments.length
    && sample.segments.every((segment) =>
      graph.segments.some((item) => item.id === segment.id && item.text === segment.text));
}

export function languageName(tag: string) {
  const known = studioLanguages.find(language => language.code === tag);
  if (known) return known.name;
  try {
    return new Intl.DisplayNames(["en"], { type: "language" }).of(tag.split("-")[0]) ?? tag;
  } catch {
    return tag || "Unspecified";
  }
}

export function stepName(id: string) {
  return id.replace(/[-_]+/g, " ").replace(/^./, (first) => first.toUpperCase());
}

/** What people see: "Step 3", counted in the order the lesson lists its steps. */
export function stepLabel(graph: Graph, id: string) {
  const index = graph.nodes.findIndex(node => node.id === id);
  return index < 0 ? stepName(id) : `Step ${index + 1}`;
}

const plainFinding: Record<string, string> = {
  missing_cue: "say what the learner should look for.",
  missing_cue_anchor: "add your own words for what to look for.",
  missing_instruction: "your words for this step are missing.",
  missing_translation: "the learner’s words are missing.",
  choice_count: "a choice needs at least two ways to go on.",
  choice_label: "every way out of a choice needs a name.",
  STRUCTURE_REVIEW_REQUIRED: "Read the note above and confirm it.",
  SOURCE_REVIEW_REQUIRED: "Say yes to your own words.",
  TRANSLATION_REVIEW_REQUIRED: "Say yes to the learner’s words.",
};

/** A finding in everyday words. One this page has no words for keeps the validator's own sentence. */
export function plainIssue(graph: Graph, issue: { code: string; nodeId?: string; message: string }) {
  const text = plainFinding[issue.code] ?? issue.message;
  return issue.nodeId ? `${stepLabel(graph, issue.nodeId)}: ${text}` : text.replace(/^./u, first => first.toUpperCase());
}

export function countWord(count: number) {
  return ["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine"][count] ?? String(count);
}

export function downloadText(text: string, filename: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "application/json;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Apply a state change inside a view transition where the browser has one; otherwise just apply it. `after` runs once the new view is in the page. */
export function morph(update: () => void, after?: () => void) {
  const apply = () => { flushSync(update); after?.(); };
  if (!("startViewTransition" in document) || matchMedia("(prefers-reduced-motion: reduce)").matches) return apply();
  // A browser may skip the animation (the viewport resized, the tab was hidden); the change itself has still been applied.
  const transition = document.startViewTransition(apply);
  for (const done of [transition.ready, transition.finished]) done.catch(() => undefined);
}

export function SourceQuote({ text, quote }: { text: string; quote?: string }) {
  const start = quote ? text.indexOf(quote) : -1;
  if (!quote || start === -1) return <>{text}</>;
  return <>{text.slice(0, start)}<mark>{quote}</mark>{text.slice(start + quote.length)}</>;
}

export function KindMark({ kind }: { kind: Step["kind"] }) {
  return <span aria-hidden="true" className={`kind-mark mark-${kind}`} />;
}

const icons = {
  arrow: "M5 12h14M13 6l6 6-6 6",
  back: "M19 12H5M11 6l-6 6 6 6",
  menu: "M4 8h16M4 16h10",
  close: "M6 6l12 12M18 6L6 18",
  check: "M5 12.5l4.5 4.5L19 7.5",
  import: "M12 4v11M7 10l5 5 5-5M5 20h14",
  export: "M12 15V4M7 9l5-5 5 5M5 20h14",
  reset: "M4 7h16M9 7V4h6v3M7 7l1 13h8l1-13",
  labs: "M9 3h6M10 3v6l-5 9a2 2 0 0 0 2 3h10a2 2 0 0 0 2-3l-5-9V3M8 15h8",
  link: "M8 16L16 8M10 8h6v6",
  mic: "M12 4a3 3 0 0 0-3 3v5a3 3 0 0 0 6 0V7a3 3 0 0 0-3-3zM6 11a6 6 0 0 0 12 0M12 17v3",
  stop: "M8 8h8v8H8z",
  lock: "M7 11V8a5 5 0 0 1 10 0v3M6 11h12v9H6z",
  help: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM9.6 9.6a2.5 2.5 0 1 1 3.4 2.3c-.6.4-1 .9-1 1.6M12 16.8h.01",
} as const;

/** Small line icons drawn for this product, all on one 24 px grid and stroke. */
export function Icon({ name }: { name: keyof typeof icons }) {
  return <svg className="icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d={icons[name]} /></svg>;
}

export function Arrow({ back = false }: { back?: boolean }) {
  return <span aria-hidden="true" className="arrow"><Icon name={back ? "back" : "arrow"} /></span>;
}
