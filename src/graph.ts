import { z } from "zod";

const id = z.string().max(64).regex(/^[A-Za-z0-9][A-Za-z0-9._-]*$/);
const stepText = z.string().max(2_000);
const anchorSchema = z.object({ segmentId: id, quote: stepText }).strict();
const segmentSchema = z.object({ id, text: z.string().max(8_000) }).strict();
const edgeSchema = z.object({ from: id, to: id, label: z.string().max(200) }).strict();
const stepSchema = z.object({
  id,
  kind: z.enum(["start", "action", "choice", "finish"]),
  instruction: stepText,
  cue: stepText,
  translation: stepText,
  anchor: anchorSchema,
  cueAnchor: anchorSchema.optional(),
}).strict();

const limits = { segments: 128, nodes: 128, edges: 512 } as const;
const graphSchema = z.object({
  title: z.string().max(160),
  sourceLanguage: z.string().max(64),
  targetLanguage: z.string().max(64),
  segments: z.array(segmentSchema),
  nodes: z.array(stepSchema),
  edges: z.array(edgeSchema),
  // Set by the compiler when a proposal could not be used as drawn and its steps were laid out in
  // spoken order. It records where the draft came from, so it is not part of a revision.
  repaired: z.literal(true).optional(),
}).strict();

export type Graph = z.infer<typeof graphSchema>;
export type Step = z.infer<typeof stepSchema>;
type Anchor = z.infer<typeof anchorSchema>;
type Edge = z.infer<typeof edgeSchema>;
type Segment = z.infer<typeof segmentSchema>;
export type Issue = { code: string; nodeId?: string; field: string; message: string };

function compare(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function groupBy<T>(items: T[], key: (item: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const k = key(item);
    const group = groups.get(k);
    if (group) group.push(item);
    else groups.set(k, [item]);
  }
  return groups;
}

function issue(code: string, field: string, message: string, nodeId?: string): Issue {
  return nodeId === undefined ? { code, field, message } : { code, nodeId, field, message };
}

function stableIssues(issues: Issue[]): Issue[] {
  const entries = new Map(issues.map(item => [
    JSON.stringify([item.nodeId ?? "", item.field, item.code, item.message]), item,
  ]));
  return [...entries.keys()].sort(compare).map(key => entries.get(key)!);
}

function readGraph(input: unknown): { graph: Graph } | { issues: Issue[] } {
  // Check collection sizes before Zod walks their elements, including sparse arrays.
  if (typeof input === "object" && input !== null) {
    const value = input as Record<string, unknown>;
    const sizeIssues: Issue[] = [];
    for (const [field, limit] of Object.entries(limits)) {
      const list = value[field];
      if (Array.isArray(list) && list.length > limit) {
        sizeIssues.push(issue("limit_exceeded", field, "At most " + limit + " items are supported."));
      }
    }
    if (sizeIssues.length) return { issues: stableIssues(sizeIssues) };
  }
  const parsed = graphSchema.safeParse(input);
  if (parsed.success) return { graph: parsed.data };
  const issues = parsed.error.issues.map(problem => issue(
    "invalid_shape", problem.path.map(String).join(".") || "graph", problem.message,
  ));
  return { issues: stableIssues(issues) };
}

/** Decode untrusted imports and proposals. Editable draft gaps are diagnosed by validateGraph. */
export function parseGraph(input: unknown): Graph {
  const result = readGraph(input);
  if ("graph" in result) return result.graph;
  throw new TypeError(result.issues.map(item => item.field + ": " + item.message).join("\n"));
}

function hasText(text: string): boolean {
  return /[^\p{White_Space}\p{Cf}\p{Cc}]/u.test(text);
}

function checkAnchor(
  anchor: Anchor, field: "anchor" | "cueAnchor", nodeId: string,
  segments: Map<string, Segment[]>, issues: Issue[],
): void {
  const matches = segments.get(anchor.segmentId);
  if (!matches || matches.length !== 1) {
    issues.push(issue("anchor_segment", field + ".segmentId", "Select one existing source segment.", nodeId));
  }
  if (!hasText(anchor.quote)) {
    issues.push(issue("missing_quote", field + ".quote", "Select the supporting source words.", nodeId));
  } else if (matches?.length === 1 && !matches[0]!.text.includes(anchor.quote)) {
    issues.push(issue("quote_mismatch", field + ".quote", "The quote must occur verbatim in this segment.", nodeId));
  }
}

function checkStep(step: Step, segments: Map<string, Segment[]>, issues: Issue[]): void {
  if (!hasText(step.instruction)) {
    issues.push(issue("missing_instruction", "instruction", "Enter an instruction.", step.id));
  }
  if (!hasText(step.translation)) {
    issues.push(issue("missing_translation", "translation", "Enter the target-language instruction.", step.id));
  }
  checkAnchor(step.anchor, "anchor", step.id, segments, issues);
  const hasCue = hasText(step.cue);
  if ((step.kind === "action" || step.kind === "choice") && !hasCue) {
    issues.push(issue("missing_cue", "cue", "Add an observable cue or decision condition.", step.id));
  }
  if (hasCue && !step.cueAnchor) {
    issues.push(issue("missing_cue_anchor", "cueAnchor", "Link the cue to a literal source quote.", step.id));
  }
  if (step.cueAnchor) checkAnchor(step.cueAnchor, "cueAnchor", step.id, segments, issues);
}

function checkTransitions(step: Step, outgoing: Edge[], issues: Issue[]): void {
  if (step.kind === "finish") {
    if (outgoing.length) issues.push(issue("finish_outgoing", "edges", "A finish must have no outgoing transitions.", step.id));
    return;
  }
  if (step.kind !== "choice") {
    if (outgoing.length !== 1) {
      issues.push(issue("next_step_count", "edges", "A start or action must lead to exactly one next step.", step.id));
    }
    return;
  }
  if (outgoing.length < 2) {
    issues.push(issue("choice_count", "edges", "A choice needs at least two branches.", step.id));
  }
  const labels = new Set<string>();
  const destinations = new Set<string>();
  for (const edge of outgoing) {
    const label = edge.label.normalize("NFKC").trim().replace(/\s+/gu, " ").toLowerCase();
    if (!hasText(label)) {
      issues.push(issue("choice_label", "edges", "Give every branch an explicit label.", step.id));
    } else if (labels.has(label)) {
      issues.push(issue("choice_duplicate_label", "edges", "Branch labels must be distinct.", step.id));
    }
    if (destinations.has(edge.to)) {
      issues.push(issue("choice_duplicate_destination", "edges", "Branches must lead to different steps.", step.id));
    }
    labels.add(label);
    destinations.add(edge.to);
  }
}

function checkPaths(
  nodes: Map<string, Step>, outgoing: Map<string, Edge[]>, start: Step | undefined, issues: Issue[],
): void {
  const incoming = new Map<string, string[]>();
  const remaining = new Map<string, number>();
  const sinks: string[] = [];
  for (const id of nodes.keys()) {
    const valid = (outgoing.get(id) ?? []).filter(edge => nodes.has(edge.to));
    remaining.set(id, valid.length);
    if (!valid.length) sinks.push(id);
    for (const edge of valid) {
      const predecessors = incoming.get(edge.to);
      if (predecessors) predecessors.push(id);
      else incoming.set(edge.to, [id]);
    }
  }

  if (start) {
    if (incoming.has(start.id)) {
      issues.push(issue("start_incoming", "edges", "The start must have no incoming transitions.", start.id));
    }
    const reachable = new Set([start.id]);
    for (const id of reachable) {
      for (const edge of outgoing.get(id) ?? []) {
        if (nodes.has(edge.to)) reachable.add(edge.to);
      }
    }
    for (const id of nodes.keys()) {
      if (!reachable.has(id)) issues.push(issue("unreachable", "edges", "No path leads here from the start.", id));
    }
  }

  // Work back from sinks. A step is safe only when every branch ends at a finish.
  // An unknown destination stays unsafe; a directed cycle prevents its own removal.
  const finishes = new Set<string>();
  for (let cursor = 0; cursor < sinks.length; cursor++) {
    const id = sinks[cursor]!;
    const edges = outgoing.get(id) ?? [];
    const safe = nodes.get(id)!.kind === "finish"
      ? edges.length === 0
      : edges.length > 0 && edges.every(edge => finishes.has(edge.to));
    if (safe) finishes.add(id);
    for (const predecessor of incoming.get(id) ?? []) {
      const count = remaining.get(predecessor)! - 1;
      remaining.set(predecessor, count);
      if (count === 0) sinks.push(predecessor);
    }
  }
  if (sinks.length < nodes.size) issues.push(issue("cycle", "edges", "The graph contains a directed cycle."));
  for (const id of nodes.keys()) {
    if (!finishes.has(id)) {
      issues.push(issue("path_without_finish", "edges", "At least one route from this step fails to end at a finish.", id));
    }
  }
}

export function validateGraph(graph: Graph): Issue[] {
  const shape = readGraph(graph);
  if ("issues" in shape) return shape.issues;
  const issues: Issue[] = [];
  for (const field of ["title", "sourceLanguage", "targetLanguage"] as const) {
    if (!hasText(graph[field])) issues.push(issue("required_text", field, "This field must contain text."));
  }
  const segments = groupBy(graph.segments, segment => segment.id);
  if (!segments.size) issues.push(issue("missing_source", "segments", "Add at least one source segment."));
  for (const [id, matches] of segments) {
    if (matches.length > 1) issues.push(issue("duplicate_segment", "segments", "Duplicate source segment ID " + id + "."));
    if (matches.some(segment => !hasText(segment.text))) {
      issues.push(issue("empty_segment", "segments", "Source segment " + id + " needs text."));
    }
  }
  const groups = groupBy(graph.nodes, step => step.id);
  const outgoing = groupBy(graph.edges, edge => edge.from);
  for (const [id, matches] of groups) {
    if (matches.length > 1) issues.push(issue("duplicate_node", "id", "Each step needs a unique ID.", id));
    for (const step of matches) {
      checkStep(step, segments, issues);
      checkTransitions(step, outgoing.get(id) ?? [], issues);
    }
  }
  const starts = graph.nodes.filter(step => step.kind === "start");
  if (starts.length !== 1) issues.push(issue("start_count", "nodes", "The graph must contain exactly one start."));
  if (!graph.nodes.some(step => step.kind === "finish")) {
    issues.push(issue("missing_finish", "nodes", "The graph needs at least one finish."));
  }
  const seenEdges = new Set<string>();
  for (const edge of graph.edges) {
    if (!groups.has(edge.from)) issues.push(issue("unknown_from", "edges", "Unknown origin " + edge.from + "."));
    if (!groups.has(edge.to)) issues.push(issue("unknown_to", "edges", "Unknown destination " + edge.to + ".", edge.from));
    const key = JSON.stringify([edge.from, edge.to, edge.label]);
    if (seenEdges.has(key)) issues.push(issue("duplicate_edge", "edges", "A transition occurs more than once.", edge.from));
    seenEdges.add(key);
  }
  // Duplicate IDs make topology ambiguous. Continue reporting other independently editable issues.
  if (groups.size === graph.nodes.length) {
    const nodes = new Map(graph.nodes.map(step => [step.id, step]));
    checkPaths(nodes, outgoing, starts.length === 1 ? starts[0] : undefined, issues);
  }
  return stableIssues(issues);
}

function ordered<T>(items: T[]): T[] {
  return items.map(item => ({ key: JSON.stringify(item), item }))
    .sort((a, b) => compare(a.key, b.key)).map(entry => entry.item);
}

function plainAnchor({ segmentId, quote }: Anchor): Anchor {
  return { segmentId, quote };
}

function canonical(graph: Graph): Graph {
  return {
    title: graph.title,
    sourceLanguage: graph.sourceLanguage,
    targetLanguage: graph.targetLanguage,
    segments: ordered(graph.segments.map(({ id, text }) => ({ id, text }))),
    nodes: ordered(graph.nodes.map(({ id, kind, instruction, cue, translation, anchor, cueAnchor }) => ({
      id, kind, instruction, cue, translation, anchor: plainAnchor(anchor),
      ...(cueAnchor ? { cueAnchor: plainAnchor(cueAnchor) } : {}),
    }))),
    edges: ordered(graph.edges.map(({ from, to, label }) => ({ from, to, label }))),
  };
}

/** Exact revision content. Array order and object-property insertion order carry no meaning. */
export function graphRevision(graph: Graph): string {
  return JSON.stringify(canonical(graph));
}

function nodeDetails(graph: Graph): Map<string, string> {
  const outgoing = groupBy(graph.edges, edge => edge.from);
  const byId = groupBy(graph.nodes, node => node.id);
  const signatures = new Map<string, string>();
  for (const [id, steps] of byId) {
    const references = new Set<string>();
    for (const step of steps) {
      references.add(step.anchor.segmentId);
      if (step.cueAnchor) references.add(step.cueAnchor.segmentId);
    }
    const evidence = graph.segments.filter(segment => references.has(segment.id));
    signatures.set(id, JSON.stringify([
      steps, outgoing.get(id) ?? [], evidence, graph.sourceLanguage, graph.targetLanguage,
    ]));
  }
  return signatures;
}

export function diffGraphs(before: Graph, after: Graph): {
  added: string[]; removed: string[]; changed: string[]; graphChanged: boolean;
} {
  const original = canonical(before);
  const revised = canonical(after);
  const previous = nodeDetails(original);
  const current = nodeDetails(revised);
  return {
    added: [...current.keys()].filter(id => !previous.has(id)).sort(compare),
    removed: [...previous.keys()].filter(id => !current.has(id)).sort(compare),
    changed: [...current.keys()].filter(id => previous.has(id) && previous.get(id) !== current.get(id)).sort(compare),
    graphChanged: JSON.stringify(original) !== JSON.stringify(revised),
  };
}

/**
 * The teacher's words that no step or cue quotes. A proposal may leave a sentence out, and nothing
 * else on a review screen would show that it is gone.
 */
export function unusedSource(graph: Graph): string[] {
  // A clarification the teacher typed in Debug and later replaced stays in the draft as a segment.
  // It was never part of the explanation that was compiled, so it is not a missing instruction.
  return graph.segments.filter(segment => !/^clarification-\d+$/u.test(segment.id)).flatMap(segment => {
    let rest = segment.text;
    for (const node of graph.nodes) {
      for (const anchor of [node.anchor, node.cueAnchor]) {
        if (anchor?.segmentId === segment.id && anchor.quote.trim()) rest = rest.split(anchor.quote).join("\n");
      }
    }
    return rest.split("\n").map(part => part.trim()).filter(part => /\p{L}/u.test(part));
  });
}
