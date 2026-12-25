import { test } from "node:test";
import assert from "node:assert/strict";
import { layoutSkillMap } from "../src/map-layout.ts";
import { paperParcelDraft } from "../src/fixture.ts";

test("visual map retains every actual step and transition including both branches", () => {
  const graph = paperParcelDraft();
  const map = layoutSkillMap(graph);
  assert.ok(map);
  assert.deepEqual(new Set(map.nodes.map(node => node.id)), new Set(graph.nodes.map(node => node.id)));
  assert.deepEqual(map.edges.map(edge => [edge.from, edge.to]), graph.edges.map(edge => [edge.from, edge.to]));
  assert.ok(map.edges.every(edge => edge.path.startsWith("M ") && !edge.path.includes("NaN")));
  const y = new Map(map.nodes.map(node => [node.id, node.y]));
  for (const edge of graph.edges) assert.ok(y.get(edge.from)! < y.get(edge.to)!);
  assert.deepEqual(layoutSkillMap(graph), map);
});

test("invalid topology always falls back to text rather than hiding or inventing edges", () => {
  const graph = paperParcelDraft();
  assert.equal(layoutSkillMap({ ...graph, edges: [...graph.edges, { from: "finish", to: "start", label: "" }] }), null);
  assert.equal(layoutSkillMap({ ...graph, edges: [...graph.edges, { from: "start", to: "absent", label: "" }] }), null);
  assert.equal(layoutSkillMap({ ...graph, nodes: [...graph.nodes, graph.nodes[0]!] }), null);
  assert.equal(layoutSkillMap({ ...graph, nodes: [], edges: [] }), null);
});

test("visual layout uses a text fallback for overly dense or long imported graphs", () => {
  const graph = paperParcelDraft();
  const original = graph.nodes[1]!;
  const nodes = Array.from({ length: 13 }, (_, index) => ({ ...original, id: "step-" + index }));
  assert.equal(layoutSkillMap({ ...graph, nodes, edges: [] }), null);
});
