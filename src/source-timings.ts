import type { Graph, Step } from "./graph.ts";

type Evidence = {
  segments: Graph["segments"];
  nodes: Pick<Step, "anchor" | "cueAnchor">[];
};
type Anchor = Step["anchor"];
export type SourceTiming = Anchor & { startSeconds: number; endSeconds: number };

type AlignedSegment = Graph["segments"][number] & {
  starts: Map<number, number>;
  ends: Map<number, number>;
};

function alignWords(segments: Evidence["segments"], words: unknown, duration: number): AlignedSegment[] {
  // The operator accepts at most 30 seconds. Reject the optional timing track as a unit.
  if (!Array.isArray(words) || !words.length || words.length > 1024 ||
      !Number.isFinite(duration) || duration <= 0 || duration > 30) return [];

  const aligned: AlignedSegment[] = [];
  let index = 0;
  let previousEnd = 0;
  for (const segment of segments) {
    const starts = new Map<number, number>();
    const ends = new Map<number, number>();
    for (const token of segment.text.matchAll(/\S+/gu)) {
      const word = words[index++] as { text?: unknown; start?: unknown; end?: unknown } | null | undefined;
      if (!word || word.text !== token[0] ||
          typeof word.start !== "number" || typeof word.end !== "number" ||
          !Number.isFinite(word.start) || !Number.isFinite(word.end) ||
          word.start < previousEnd || word.end <= word.start || word.end > duration) return [];
      starts.set(token.index, word.start);
      ends.set(token.index + token[0].length, word.end);
      previousEnd = word.end;
    }
    aligned.push({ ...segment, starts, ends });
  }
  return index === words.length ? aligned : [];
}

function uniqueRange(anchor: Anchor, segments: AlignedSegment[]): SourceTiming | undefined {
  if (!anchor.quote.trim()) return;
  let result: SourceTiming | undefined;
  for (const segment of segments) {
    const offset = segment.text.indexOf(anchor.quote);
    if (offset < 0) continue;
    // Even a second literal occurrence inside a longer token makes the original anchor ambiguous.
    if (result || segment.id !== anchor.segmentId || segment.text.indexOf(anchor.quote, offset + 1) !== -1) return;
    const startSeconds = segment.starts.get(offset);
    const endSeconds = segment.ends.get(offset + anchor.quote.length);
    if (startSeconds === undefined || endSeconds === undefined) return;
    result = { ...anchor, startSeconds, endSeconds };
  }
  return result;
}

/** Map the original, capture-ordered transcript and proposal. Never derive timings from an edited graph. */
export function sourceQuoteTimings(evidence: Evidence, words: unknown, durationSeconds: number): SourceTiming[] {
  const segments = alignWords(evidence.segments, words, durationSeconds);
  if (!segments.length) return [];
  const timings: SourceTiming[] = [];
  const seen = new Set<string>();
  for (const node of evidence.nodes) {
    for (const anchor of [node.anchor, node.cueAnchor]) {
      if (!anchor) continue;
      const key = JSON.stringify([anchor.segmentId, anchor.quote]);
      if (seen.has(key)) continue;
      seen.add(key);
      const range = uniqueRange(anchor, segments);
      if (range) timings.push(range);
    }
  }
  return timings;
}
