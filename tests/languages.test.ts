import assert from "node:assert/strict";
import { test } from "node:test";
import { exampleCorrectionFor, paperParcelDraft } from "../src/fixture.ts";
import { validateGraph } from "../src/graph.ts";
import { htmlLanguageTag, isStudioLanguage, studioLanguages } from "../src/languages.ts";
import { createProject, editCue, publish, reviewDraft, exportRelease, importDraft } from "../src/project.ts";

const nativeScripts = {
  "en-IN": /[A-Za-z]/u,
  "bn-IN": /\p{Script=Bengali}/u,
  "gu-IN": /\p{Script=Gujarati}/u,
  "hi-IN": /\p{Script=Devanagari}/u,
  "kn-IN": /\p{Script=Kannada}/u,
  "ml-IN": /\p{Script=Malayalam}/u,
  "mr-IN": /\p{Script=Devanagari}/u,
  "od-IN": /\p{Script=Oriya}/u,
  "pa-IN": /\p{Script=Gurmukhi}/u,
  "ta-IN": /\p{Script=Tamil}/u,
  "te-IN": /\p{Script=Telugu}/u,
} as const;

test("ten distinct Indian language codes plus English", () => {
  assert.equal(studioLanguages.length, 11);
  assert.equal(new Set(studioLanguages.map(l => l.code)).size, 11);
  assert.equal(isStudioLanguage("xx-IN"), false);
  assert.equal(htmlLanguageTag("od-IN"),"or-IN");
  assert.equal(exampleCorrectionFor("xx-IN"), undefined);
});

for (const { code, name } of studioLanguages) test(`${name}: native-script draft, source preservation, blocked cue and reviewed release`, () => {
  const project = createProject(code);
  const graph = project.draft;
  const base = paperParcelDraft();
  assert.equal(graph.sourceLanguage, "ml-IN");
  assert.equal(graph.targetLanguage, code);
  assert.deepEqual(graph.segments, base.segments);
  assert.deepEqual(graph.nodes.map(n => [n.id, n.kind, n.instruction, n.anchor, n.cueAnchor]),
    base.nodes.map(n => [n.id, n.kind, n.instruction, n.anchor, n.cueAnchor]));
  assert.deepEqual(graph.edges.map(e => [e.from, e.to]), base.edges.map(e => [e.from, e.to]));
  assert.deepEqual(validateGraph(graph).map(i => i.code), ["missing_cue"]);
  for (const text of [graph.title, ...graph.nodes.map(n => n.translation),
    ...graph.nodes.map(n => n.cue).filter(Boolean), ...graph.edges.map(e => e.label).filter(Boolean)]) {
    assert.match(text, nativeScripts[code]);
  }
  assert.throws(() => publish(project));
  const cue = exampleCorrectionFor(code)!;
  assert.match(cue.learnerCue, nativeScripts[code]);
  const repaired = editCue(project, cue.nodeId, cue.sourceCue, cue.learnerCue);
  assert.deepEqual(validateGraph(repaired.draft), []);
  assert.throws(() => publish(reviewDraft(repaired, "source")));
  const reviewed = publish(reviewDraft(reviewDraft(repaired, "source"), "translation"));
  assert.equal(reviewed.releases[0]?.graph.targetLanguage, code);
  const imported = importDraft(exportRelease(reviewed, 1));
  assert.deepEqual(imported.review, {source:null,translation:null});
  assert.equal(imported.draft.nodes.find(n=>n.id==="tuck")?.cue, cue.learnerCue);
  assert.throws(() => publish(imported));
});
