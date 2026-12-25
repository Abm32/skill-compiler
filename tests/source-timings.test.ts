import assert from "node:assert/strict";
import { test } from "node:test";
import { sourceQuoteTimings } from "../src/source-timings.ts";
import type { Step } from "../src/graph.ts";

const segments = [
  { id: "s1", text: "   കടലാസ്,  മടക്കുക." },
  { id: "s2", text: "അറ്റം\tനോക്കൂ!" },
];
const anchor = { segmentId: "s1", quote: "കടലാസ്,  മടക്കുക." };
const cueAnchor = { segmentId: "s2", quote: "നോക്കൂ!" };
const evidence = { segments, nodes: [{ anchor, cueAnchor }, { anchor: cueAnchor }] };
const words = [
  { text: "കടലാസ്,", start: 0, end: 0.5 },
  { text: "മടക്കുക.", start: 0.65, end: 1.25 },
  { text: "അറ്റം", start: 1.25, end: 1.5 },
  { text: "നോക്കൂ!", start: 1.6, end: 2 },
];

test("literal Malayalam quotes and cues use exact first and last word times", () => {
  assert.deepEqual(sourceQuoteTimings(evidence, words, 2), [
    { ...anchor, startSeconds: 0, endSeconds: 1.25 },
    { ...cueAnchor, startSeconds: 1.6, endSeconds: 2 },
  ]);
});

test("an ambiguous phrase is omitted even when repetitions overlap or span different segments", () => {
  const segments = [{ id: "s1", text: "fold fold fold" }, { id: "s2", text: "fold closed." }];
  const timed = ["fold", "fold", "fold", "fold", "closed."].map((text, i) => ({ text, start: i, end: i + 1 }));
  const anchors: Step["anchor"][] = [
    { segmentId: "s1", quote: "fold fold" }, { segmentId: "s2", quote: "fold" },
    { segmentId: "s1", quote: "closed." }, { segmentId: "s2", quote: "closed." },
  ];
  const nodes = anchors.map(anchor => ({ anchor }));
  assert.deepEqual(sourceQuoteTimings({ segments, nodes }, timed, 5),
    [{ segmentId: "s2", quote: "closed.", startSeconds: 4, endSeconds: 5 }]);
});

test("a full word is ambiguous if the same literal quote also occurs inside another token", () => {
  const segments = [{ id: "s1", text: "unfold then fold" }];
  const nodes = [{ anchor: { segmentId: "s1", quote: "fold" } }];
  const words = ["unfold", "then", "fold"].map((text, i) => ({ text, start: i, end: i + 1 }));
  assert.deepEqual(sourceQuoteTimings({ segments, nodes }, words, 3), []);
});

test("subwords, omitted punctuation, rewritten spacing and cross-segment quotes do not receive ranges", () => {
  for (const quote of ["ടലാസ്,", "കടലാസ്", "മടക്കുക", "കടലാസ്, മടക്കുക.", "മടക്കുക. അറ്റം", " "]) {
    assert.deepEqual(sourceQuoteTimings({ segments, nodes: [{ anchor: { segmentId: "s1", quote } }] }, words, 2), []);
  }
});

test("absent, extra, reordered or mismatched provider words discard every range", () => {
  const changed = (index: number, replacement: unknown) => words.map((word, i) => i === index ? replacement : word);
  for (const invalid of [
    undefined, null, [], "bad", {}, words.slice(1), [...words, words[0]], [...words].reverse(),
    changed(2, null), changed(0, { ...words[0], text: "കടലാസ്" }),
    changed(3, { ...words[3], text: "different" }), Array(1025).fill(words[0]),
  ]) assert.deepEqual(sourceQuoteTimings(evidence, invalid, 2), []);
});

test("invalid, overlapping or out-of-clip intervals never yield partial metadata", () => {
  for (const [start, end] of [
    [-0.01, 0.5], [0, 0], [1.1, 1], [NaN, 1], [0, Infinity],
    [0.4, 0.7], [1.3, 2.01], ["0.65", 1.25], [0.65, null],
  ]) {
    const bad = words.map((word, index) => index === 1 ? { ...word, start, end } : word);
    assert.deepEqual(sourceQuoteTimings(evidence, bad, 2), []);
  }
  for (const duration of [0, -1, 1.99, NaN, Infinity, 30.01]) {
    assert.deepEqual(sourceQuoteTimings(evidence, words, duration), []);
  }
});
