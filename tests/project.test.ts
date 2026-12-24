import assert from "node:assert/strict";
import { test } from "node:test";
import {
  createProject, editCue, editTranslation, exampleCorrection, exportDraft, exportRelease, importDraft,
  publish, releaseIssues, reportStuck, restoreProject, reviewDraft,
} from "../src/project.ts";
import { diffGraphs, graphRevision } from "../src/graph.ts";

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
