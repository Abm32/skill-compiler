import { z } from "zod";
import { graphRevision, parseGraph, unusedSource, validateGraph } from "./graph.ts";
import type { Graph, Issue } from "./graph.ts";
import { paperParcelDraft } from "./fixture.ts";
import type { StudioLanguage } from "./languages.ts";
export { exampleCorrection } from "./fixture.ts";

type ReviewKind = "source" | "translation";
/** `structure` is the teacher's word that a repaired or incomplete draft is still the lesson they teach. */
type Review = Record<ReviewKind, string | null> & { structure?: string | null };
export type Project = {
  draft: Graph;
  review: Review;
  releases: { version: number; graph: Graph }[];
  reports: { version: number; nodeId: string; message: string }[];
};

const maxReleases = 30;
const maxReports = 256;
/** Longest stuck report a learner can save. */
export const maxReportChars = 500;
const maxTransfer = 4_000_000;
const noReview = (): Review => ({ source: null, translation: null });

function draftProject(graph: Graph): Project {
  return { draft: graph, review: noReview(), releases: [], reports: [] };
}

export function createProject(language: StudioLanguage = "en-IN"): Project {
  return draftProject(paperParcelDraft(language));
}

function readJson(json: string): unknown {
  if (!json || json.length > maxTransfer) throw new Error("The project file is empty or too large.");
  try {
    return JSON.parse(json) as unknown;
  } catch {
    throw new Error("Choose a valid Skill Compiler JSON file.");
  }
}

function textField(value: string, max: number, name: string): string {
  const text = value.trim();
  if (!text || text.length > max) throw new Error(`Enter ${name} using 1–${max} characters.`);
  return text;
}

function requireNode(graph: Graph, id: string) {
  const node = graph.nodes.find(step => step.id === id);
  if (!node) throw new Error("This step does not exist in the selected version.");
  return node;
}

function update(p: Project, graph: Graph): Project {
  const draft = parseGraph(graph);
  if (graphRevision(p.draft) === graphRevision(draft)) return p;
  return { ...p, draft, review: noReview() };
}

export function editCue(p: Project, nodeId: string, sourceCue: string, learnerCue: string): Project {
  const node = requireNode(p.draft, nodeId);
  const original = textField(sourceCue, 2000, "the teacher's exact clarification");
  const cue = textField(learnerCue, 2000, "the learner's cue");
  if (node.cueAnchor?.quote === original && node.cue === cue) return p;
  let segments = p.draft.segments;
  let anchor = node.cueAnchor;
  if (!anchor || anchor.quote !== original) {
    const ids = new Set(segments.map(segment => segment.id));
    let serial = 1;
    while (ids.has(`clarification-${serial}`)) serial++;
    const id = `clarification-${serial}`;
    segments = [...segments, { id, text: original }];
    anchor = { segmentId: id, quote: original };
  }
  return update(p, {
    ...p.draft, segments,
    nodes: p.draft.nodes.map(step => step.id === nodeId ? { ...step, cue, cueAnchor: anchor } : step),
  });
}

export function editTranslation(p: Project, nodeId: string, value: string): Project {
  requireNode(p.draft, nodeId);
  const translation = textField(value, 2000, "the learner's wording");
  return update(p, { ...p.draft,
    nodes: p.draft.nodes.map(step => step.id === nodeId ? { ...step, translation } : step),
  });
}

const structureMessage = "Confirm the note on this draft: words of the teacher that no step quotes, or steps laid out again in spoken order.";
/**
 * A draft whose steps the compiler laid out again, or one that leaves some of the teacher's words
 * out of every step, may have lost a branch or an instruction. Only the teacher can say it has not.
 */
function structureUnconfirmed(p: Project): boolean {
  return (p.draft.repaired === true || unusedSource(p.draft).length > 0) && p.review.structure !== graphRevision(p.draft);
}

export function reviewDraft(p: Project, kind: ReviewKind | "structure"): Project {
  const issue = validateGraph(p.draft)[0];
  if (issue) throw new Error(issue.message);
  if (kind !== "structure" && structureUnconfirmed(p)) throw new Error(structureMessage);
  return { ...p, review: { ...p.review, [kind]: graphRevision(p.draft) } };
}

export function releaseIssues(p: Project): Issue[] {
  const issues = validateGraph(p.draft);
  const revision = graphRevision(p.draft);
  if (structureUnconfirmed(p)) issues.push({ code: "STRUCTURE_REVIEW_REQUIRED", field: "structure", message: structureMessage });
  for (const kind of ["source", "translation"] as const) {
    if (p.review[kind] !== revision) issues.push({
      code: kind === "source" ? "SOURCE_REVIEW_REQUIRED" : "TRANSLATION_REVIEW_REQUIRED",
      field: kind, message: kind === "source"
        ? "Review the original instructions and their evidence for this revision."
        : "Review the learner wording, including quantities, orientation and negation.",
    });
  }
  const latest = p.releases.at(-1);
  if (latest && graphRevision(latest.graph) === revision) {
    issues.push({ code: "ALREADY_RELEASED", field: "release", message: "The current draft already matches the latest release." });
  }
  return issues;
}

export function publish(p: Project): Project {
  const issue = releaseIssues(p)[0];
  if (issue) throw new Error(issue.message);
  if (p.releases.length >= maxReleases) throw new Error("This project has reached its release limit.");
  const release = { version: (p.releases.at(-1)?.version ?? 0) + 1, graph: structuredClone(p.draft) };
  return { ...p, releases: [...p.releases, release] };
}

function requireRelease(p: Project, version: number) {
  const release = p.releases.find(item => item.version === version);
  if (!release) throw new Error("Choose an existing release.");
  return release;
}

export function reportStuck(p: Project, version: number, nodeId: string, message: string): Project {
  requireNode(requireRelease(p, version).graph, nodeId);
  const note = textField(message, maxReportChars, "the learner's question");
  if (p.reports.length >= maxReports) throw new Error("This project has reached its report limit.");
  return { ...p, reports: [...p.reports, { version, nodeId, message: note }] };
}

export function exportDraft(p: Project): string {
  return JSON.stringify({ schemaVersion: 1, graph: p.draft }, null, 2);
}

export function exportRelease(p: Project, version: number): string {
  const graph = requireRelease(p, version).graph;
  const revision = graphRevision(graph);
  return JSON.stringify({ schemaVersion: 1, kind: "reviewed-release", version, graph,
    review: { source: revision, translation: revision } }, null, 2);
}

const transfer = z.object({ schemaVersion: z.literal(1), graph: z.unknown() });
export function importDraft(json: string): Project {
  const envelope = transfer.parse(readJson(json));
  return draftProject(parseGraph(envelope.graph));
}

const savedProject = z.strictObject({
  draft: z.unknown(),
  review: z.strictObject({ source: z.string().nullable(), translation: z.string().nullable(), structure: z.string().nullable().optional() }),
  releases: z.array(z.strictObject({ version: z.number().int().positive(), graph: z.unknown() })).max(maxReleases),
  reports: z.array(z.strictObject({ version: z.number().int().positive(), nodeId: z.string(), message: z.string().trim().min(1).max(maxReportChars) })).max(maxReports),
});

// Only the browser's own local-save path uses this format. User-chosen files use importDraft.
export function restoreProject(json: string): Project {
  const saved = savedProject.parse(readJson(json));
  const draft = parseGraph(saved.draft);
  const revision = graphRevision(draft);
  const releases = saved.releases.map((release, index) => {
    const graph = parseGraph(release.graph);
    if (release.version !== index + 1 || validateGraph(graph).length > 0) {
      throw new Error("The saved release history could not be verified.");
    }
    return { version: release.version, graph };
  });
  const result: Project = { draft, releases, reports: saved.reports, review: {
    source: saved.review.source === revision ? revision : null,
    translation: saved.review.translation === revision ? revision : null,
    ...(saved.review.structure === revision ? { structure: revision } : {}),
  } };
  for (const report of result.reports) requireNode(requireRelease(result, report.version).graph, report.nodeId);
  return result;
}
