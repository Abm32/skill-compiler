import assert from "node:assert/strict";
import { test } from "node:test";
import { diffGraphs, graphRevision, parseGraph, validateGraph } from "../src/graph.ts";
import { paperParcelDraft } from "../src/fixture.ts";
import type { Graph } from "../src/graph.ts";

function validGraph(): Graph {
  const graph = paperParcelDraft();
  const node = graph.nodes.find(n => n.id === "tuck")!;
  const segment = { id: "teacher-clarification", text: "താഴത്തെ മടക്കിന്റെ അരികിനടിയിൽ തിരുകുക." };
  graph.segments.push(segment);
  node.cue = "Slide the point underneath the lower flap edge.";
  node.cueAnchor = { segmentId: segment.id, quote: segment.text };
  return graph;
}
function codes(graph: Graph): string[] {
  return validateGraph(graph).map(issue => issue.code);
}

test("synthetic draft locates missing physical cue and no other issue", () => {
  const issues = validateGraph(paperParcelDraft());
  assert.deepEqual(issues.map(i => [i.code, i.nodeId]), [["missing_cue", "tuck"]]);
});
test("valid branched graph and linear graph both compile", () => {
  const graph = validGraph();
  assert.deepEqual(validateGraph(graph), []);
  const linear = structuredClone(graph);
  linear.nodes = linear.nodes.filter(n => n.id !== "check" && n.id !== "retuck");
  linear.edges = linear.edges.filter(e => !["check", "retuck"].includes(e.from) && !["check", "retuck"].includes(e.to));
  linear.edges.push({from:"tuck",to:"finish",label:""});
  assert.deepEqual(validateGraph(linear), []);
});
test("duplicate node and segment IDs fail deterministically", () => {
  const g = validGraph();
  g.nodes.push(structuredClone(g.nodes[0]!));
  g.segments.push(structuredClone(g.segments[0]!));
  assert.ok(codes(g).includes("duplicate_node"));
  assert.ok(codes(g).includes("duplicate_segment"));
});
test("empty or extra start and missing finish are rejected", () => {
  const g = validGraph();
  g.nodes.find(n => n.id === "start")!.kind = "action";
  g.nodes.find(n => n.id === "finish")!.kind = "action";
  assert.ok(codes(g).includes("start_count"));
  assert.ok(codes(g).includes("missing_finish"));
  const h = validGraph();
  h.nodes.find(n => n.id === "tuck")!.kind = "start";
  assert.ok(codes(h).includes("start_count"));
});
test("unknown edge endpoints are rejected", () => {
  const g = validGraph();
  g.edges.push({from:"missing",to:"nonexistent",label:""});
  const issues = codes(g);
  assert.ok(issues.includes("unknown_from"));
  assert.ok(issues.includes("unknown_to"));
});
test("cycle and nonterminating paths fail; unreachable nodes are reported", () => {
  const g = validGraph();
  g.edges.find(e => e.from === "retuck")!.to = "check";
  assert.ok(codes(g).includes("cycle"));
  assert.ok(codes(g).includes("path_without_finish"));
  const h = validGraph();
  h.edges = h.edges.filter(e => e.from !== "start");
  assert.ok(codes(h).includes("unreachable"));
  assert.ok(codes(h).includes("next_step_count"));
});
test("choice branches need distinct, nonblank labels and destinations", () => {
  const g = validGraph();
  const exits = g.edges.filter(e => e.from === "check");
  exits[0]!.label = " ";
  assert.ok(codes(g).includes("choice_label"));
  exits[0]!.label = "same";
  exits[1]!.label = " SAME ";
  exits[1]!.to = exits[0]!.to;
  assert.ok(codes(g).includes("choice_duplicate_label"));
  assert.ok(codes(g).includes("choice_duplicate_destination"));
});
test("invalid or blank exact Malayalam evidence blocks approval", () => {
  const g = validGraph();
  const tuck = g.nodes.find(n => n.id === "tuck")!;
  tuck.anchor.quote += "!";
  assert.ok(codes(g).includes("quote_mismatch"));
  tuck.anchor.quote = "\u200b";
  assert.ok(codes(g).includes("missing_quote"));
  tuck.anchor.segmentId = "missing";
  assert.ok(codes(g).includes("anchor_segment"));
});
test("missing translation or cue evidence blocks release", () => {
  const g = validGraph();
  const node = g.nodes.find(n => n.id === "tuck")!;
  node.translation = "";
  delete node.cueAnchor;
  assert.ok(codes(g).includes("missing_translation"));
  assert.ok(codes(g).includes("missing_cue_anchor"));
});
test("untrusted schema rejects embedded approval and oversize graphs", () => {
  const g = validGraph();
  assert.throws(() => parseGraph({ ...g, approved: true }), TypeError);
  assert.throws(() => parseGraph({ ...g, nodes: Array(129).fill(g.nodes[0]) }), TypeError);
  assert.throws(() => parseGraph({ ...g, nodes: null }), TypeError);
});
test("semantic revision ignores ordering but marks edits and evidence changes", () => {
  const g = validGraph();
  const h = structuredClone(g);
  h.edges.reverse(); h.nodes.reverse(); h.segments.reverse();
  assert.equal(graphRevision(g), graphRevision(h));
  assert.deepEqual(diffGraphs(g, h), {added:[],removed:[],changed:[],graphChanged:false});
  h.nodes.find(n => n.id === "tuck")!.cue += " Check.";
  assert.notEqual(graphRevision(g), graphRevision(h));
  assert.deepEqual(diffGraphs(g, h).changed, ["tuck"]);
});
test("words of the teacher that no step or cue quotes are listed, and a fully quoted lesson lists none",async()=>{
  const {unusedSource}=await import("../src/graph.ts");
  const {paperParcelDraft}=await import("../src/fixture.ts");
  const whole=paperParcelDraft();
  assert.deepEqual(unusedSource(whole),[]);
  // The teacher said one more sentence in the first segment, and no step quotes it.
  const [first,...others]=whole.segments;
  const longer={...whole,segments:[{...first!,text:first!.text+" നടുവിൽ മടക്കുക."},...others]};
  assert.deepEqual(unusedSource(longer),["നടുവിൽ മടക്കുക."]);
  // Punctuation and spaces between quotes are not words.
  assert.deepEqual(unusedSource({...whole,segments:whole.segments.map(segment=>({...segment,text:" · "+segment.text+" । "}))}),[]);
});
