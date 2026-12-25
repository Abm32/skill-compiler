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

export function SourceQuote({ text, quote }: { text: string; quote?: string }) {
  const start = quote ? text.indexOf(quote) : -1;
  if (!quote || start === -1) return <>{text}</>;
  return <>{text.slice(0, start)}<mark>{quote}</mark>{text.slice(start + quote.length)}</>;
}

export function KindMark({ kind }: { kind: Step["kind"] }) {
  return <span aria-hidden="true" className={`kind-mark mark-${kind}`} />;
}

export function Arrow({ back = false }: { back?: boolean }) {
  return <span aria-hidden="true" className="arrow">{back ? "←" : "→"}</span>;
}
