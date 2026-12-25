import type { Graph } from "./graph.ts";

export type MapNode = { id: string; x: number; y: number };
export type MapEdge = { from: string; to: string; path: string };
export type SkillMap = { width: number; height: number; nodeWidth: number; nodeHeight: number; nodes: MapNode[]; edges: MapEdge[] };

/**
 * Compact, deterministic layer layout. A missing cue is still drawable; malformed
 * topology and dense graphs use the explicit text-map fallback. Never modifies
 * the underlying evidence, graph validation or release behavior.
 */
export function layoutSkillMap(graph: Graph): SkillMap | null {
  const nodes = graph.nodes;
  if (!nodes.length || nodes.length > 12) return null;
  const ids = new Set(nodes.map(node => node.id));
  if (ids.size !== nodes.length) return null;
  const incoming = new Map(nodes.map(node => [node.id, 0]));
  const outgoing = new Map(nodes.map(node => [node.id, [] as string[]]));
  for (const edge of graph.edges) {
    if (!ids.has(edge.from) || !ids.has(edge.to)) return null;
    incoming.set(edge.to, incoming.get(edge.to)! + 1);
    outgoing.get(edge.from)!.push(edge.to);
  }

  const roots = nodes.filter(node => incoming.get(node.id) === 0);
  if (roots.length !== 1 || roots[0]!.kind !== "start") return null;
  const queues = [roots[0]!.id];
  const ranks = new Map<string, number>([[queues[0]!, 0]]);
  for (let cursor = 0; cursor < queues.length; cursor++) {
    const id = queues[cursor]!;
    const rank = ranks.get(id)!;
    for (const to of outgoing.get(id)!) {
      ranks.set(to, Math.max(ranks.get(to) ?? 0, rank + 1));
      const remaining = incoming.get(to)! - 1;
      incoming.set(to, remaining);
      if (remaining === 0) queues.push(to);
    }
  }
  if (queues.length !== nodes.length) return null;

  const layers: string[][] = [];
  for (const node of nodes) {
    const rank = ranks.get(node.id)!;
    (layers[rank] ??= []).push(node.id);
  }
  if (layers.length > 8 || layers.some(row => row.length > 2)) return null;

  const width = 560;
  const nodeWidth = 220;
  const nodeHeight = 55;
  const rowGap = 82;
  const positioned: MapNode[] = [];
  layers.forEach((row, rank) => {
    row.forEach((id, column) => positioned.push({
      id,
      x: row.length === 1 ? width / 2 : (column === 0 ? 145 : 415),
      y: 12 + rank * rowGap,
    }));
  });
  const positions = new Map(positioned.map(node => [node.id, node]));
  const edges: MapEdge[] = graph.edges.map(edge => {
    const from = positions.get(edge.from)!;
    const to = positions.get(edge.to)!;
    const bottom = from.y + nodeHeight;
    const top = to.y;
    const middle = (bottom + top) / 2;
    let path: string;
    if (ranks.get(edge.to)! - ranks.get(edge.from)! > 1) {
      const gutter = from.x < width / 2 ? 9 : width - 9;
      // Bypass intermediate nodes in the outside gutter.
      path = `M ${from.x} ${bottom} C ${from.x} ${bottom + 16}, ${gutter} ${bottom + 12}, ${gutter} ${bottom + 30} L ${gutter} ${top - 26} C ${gutter} ${top - 8}, ${to.x} ${top - 12}, ${to.x} ${top - 4}`;
    } else {
      path = `M ${from.x} ${bottom} C ${from.x} ${middle}, ${to.x} ${middle}, ${to.x} ${top - 4}`;
    }
    return { from: edge.from, to: edge.to, path };
  });
  return { width, height: 24 + (layers.length - 1) * rowGap + nodeHeight, nodeWidth, nodeHeight, nodes: positioned, edges };
}
