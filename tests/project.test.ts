import assert from "node:assert/strict";
import { test } from "node:test";
import {
  createProject, editCue, editTranslation, exampleCorrection, exportDraft, exportRelease, importDraft,
  publish, releaseIssues, reportStuck, restoreProject, reviewDraft,
} from "../src/project.ts";
import { readFileSync } from "node:fs";
import { diffGraphs, graphRevision, unusedSource } from "../src/graph.ts";

const repair = () => {
  const c = exampleCorrection;
  return editCue(createProject(), c.nodeId, c.sourceCue, c.learnerCue);
};
const approve = (p: ReturnType<typeof createProject>) => reviewDraft(reviewDraft(p, "source"), "translation");
test("missing cue prevents approval and publication", () => {
  const p = createProject();
  assert.ok(releaseIssues(p).some(i => i.code === "missing_cue"));
  assert.throws(() => reviewDraft(p,"source"));
  assert.throws(() => publish(p));
});
test("teacher clarification and two independent local reviews permit v1", () => {
  const repaired = repair();
  const sourceOnly = reviewDraft(repaired,"source");
  assert.throws(() => publish(sourceOnly), /learner wording/);
  const p = publish(approve(repaired));
  assert.equal(p.releases.length,1);
  assert.equal(p.releases[0]!.version,1);
  assert.deepEqual(diffGraphs(createProject().draft,p.draft).changed,["tuck"]);
  assert.throws(() => publish(p), /already matches/);
});
test("translation or clarification change invalidates stale review", () => {
  const p = approve(repair());
  const revised = editTranslation(p,"tuck","Tuck the point under the lower flap.");
  assert.equal(revised.review.source,null);
  assert.equal(revised.review.translation,null);
  assert.throws(() => publish(revised));
  assert.notEqual(graphRevision(p.draft),graphRevision(revised.draft));
});
test("learner report is pinned to release v1; new clarification makes v2", () => {
  const original = publish(approve(repair()));
  const reported = reportStuck(original,1,"tuck","How can I see which edge is open?");
  assert.throws(() => reportStuck(reported,99,"tuck","bad version"));
  assert.throws(() => reportStuck(reported,1,"missing","bad step"));
  const revised = editCue(reported,"tuck","താഴത്തെ മടക്കിന്റെ തുറന്ന അരിക് അല്പം ഉയർത്തുക.","Lift the open edge slightly.");
  const second = publish(approve(revised));
  assert.deepEqual(second.reports, [{version:1,nodeId:"tuck",message:"How can I see which edge is open?"}]);
  assert.deepEqual(second.releases.map(r=>r.version),[1,2]);
  assert.equal(graphRevision(second.releases[0]!.graph),graphRevision(original.draft));
  assert.deepEqual(diffGraphs(second.releases[0]!.graph,second.releases[1]!.graph).changed,["tuck"]);
});
test("exported release imported from another person is always an untrusted draft", () => {
  const p = publish(approve(repair()));
  const draft = importDraft(exportRelease(p,1));
  assert.deepEqual(draft.review,{source:null,translation:null});
  assert.deepEqual(draft.releases,[]);
  assert.throws(() => publish(draft));
  assert.equal(graphRevision(importDraft(exportDraft(p)).draft),graphRevision(p.draft));
});
test("local project restore preserves history but drops stale reviews", () => {
  const p = publish(approve(repair()));
  const restored = restoreProject(JSON.stringify(p));
  assert.deepEqual(restored,p);
  const modified = structuredClone(p);
  modified.draft.nodes.find(n=>n.id==="tuck")!.translation = "New wording";
  const stale = restoreProject(JSON.stringify(modified));
  assert.equal(stale.review.source,null);
  assert.equal(stale.review.translation,null);
});
test("oversize report and invalid restore history are rejected", () => {
  const p = publish(approve(repair()));
  assert.throws(() => reportStuck(p,1,"tuck","x".repeat(501)));
  const wrong = structuredClone(p);
  wrong.releases[0]!.version = 2;
  assert.throws(() => restoreProject(JSON.stringify(wrong)));
});

const needsConfirming = (p: ReturnType<typeof createProject>) => releaseIssues(p).some(issue => issue.code === "STRUCTURE_REVIEW_REQUIRED");
test("a draft that leaves the teacher's words out of every step is not reviewed or published until the teacher confirms it", () => {
  const file = readFileSync(new URL("./fixtures/compile-draft-2026-12-26-omission.json", import.meta.url), "utf8");
  const imported = importDraft(file);
  assert.deepEqual(unusedSource(imported.draft), ["മേൽമൂല പുറത്തു കാണുന്നുണ്ടോ എന്ന് നോക്കുക.", "മേൽമൂല പുറത്തു കാണരുത്."]);
  // Nothing is confirmed while the draft still has findings.
  assert.throws(() => reviewDraft(imported, "structure"), /cue/);
  let p = imported;
  for (const id of ["step-2", "step-3", "step-4", "step-5", "step-7"]) p = editCue(p, id, "കാണേണ്ടത് " + id, "What to see at " + id);
  assert.deepEqual(releaseIssues(p).map(issue => issue.code), ["STRUCTURE_REVIEW_REQUIRED", "SOURCE_REVIEW_REQUIRED", "TRANSLATION_REVIEW_REQUIRED"]);
  assert.throws(() => reviewDraft(p, "source"), /no step quotes/);
  assert.throws(() => reviewDraft(p, "translation"), /no step quotes/);
  assert.throws(() => publish(p), /no step quotes/);
  const confirmed = reviewDraft(p, "structure");
  assert.ok(!needsConfirming(confirmed));
  assert.throws(() => publish(confirmed), /Review the original/);
  assert.equal(publish(approve(confirmed)).releases.length, 1);
  // The confirmation is for one revision: any edit asks for it again, and the words are still listed.
  const edited = editTranslation(approve(confirmed), "step-2", "Fold both side corners to the middle.");
  assert.ok(needsConfirming(edited));
  assert.equal(unusedSource(edited.draft).length, 2);
  // A saved studio keeps the confirmation only for the revision it was given for.
  assert.ok(!needsConfirming(restoreProject(JSON.stringify(confirmed))));
  assert.ok(needsConfirming(restoreProject(JSON.stringify({ ...confirmed, review: { ...confirmed.review, structure: "another revision" } }))));
  assert.ok(needsConfirming(restoreProject(JSON.stringify({ ...confirmed, review: { source: null, translation: null } }))));
});
test("a draft the compiler repaired keeps its mark and needs the same confirmation; an unmarked, fully quoted draft needs none", () => {
  const sample = repair();
  assert.deepEqual(unusedSource(sample.draft), []);
  assert.ok(!needsConfirming(sample));
  const repaired = importDraft(JSON.stringify({ schemaVersion: 1, graph: { ...sample.draft, repaired: true } }));
  assert.equal(repaired.draft.repaired, true);
  assert.equal(graphRevision(repaired.draft), graphRevision(sample.draft), "the mark says where a draft came from; it is not content");
  assert.equal(releaseIssues(repaired)[0]!.code, "STRUCTURE_REVIEW_REQUIRED");
  assert.throws(() => reviewDraft(repaired, "source"), /spoken order/);
  assert.throws(() => publish(repaired), /spoken order/);
  const released = publish(approve(reviewDraft(repaired, "structure")));
  assert.equal(released.releases[0]!.graph.repaired, true);
  // The mark survives an edit, an export and a saved studio, so the next revision asks again.
  const next = editTranslation(released, exampleCorrection.nodeId, "Tuck the top point under the fold.");
  assert.equal(next.draft.repaired, true);
  assert.ok(needsConfirming(next));
  assert.equal(importDraft(exportDraft(next)).draft.repaired, true);
  assert.equal(restoreProject(JSON.stringify(next)).draft.repaired, true);
  // Only the compiler's own mark is accepted.
  assert.throws(() => importDraft(JSON.stringify({ schemaVersion: 1, graph: { ...sample.draft, repaired: false } })));
});
