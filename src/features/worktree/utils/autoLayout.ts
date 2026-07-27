import type { WorkEdge, WorkNode } from "../types";

export function autoLayout(
  nodes: WorkNode[],
  edges: WorkEdge[]
): Map<string, { x: number; y: number }> {
  const incoming = new Map(nodes.map((node) => [node.id, 0]));
  const outgoing = new Map<string, string[]>();
  for (const edge of edges) {
    if (edge.relationType === "reference") continue;
    incoming.set(edge.targetNodeId, (incoming.get(edge.targetNodeId) ?? 0) + 1);
    outgoing.set(edge.sourceNodeId, [
      ...(outgoing.get(edge.sourceNodeId) ?? []),
      edge.targetNodeId
    ]);
  }

  const levels = new Map<string, number>();
  const queue = nodes.filter((node) => incoming.get(node.id) === 0).map((node) => node.id);
  for (const node of nodes) levels.set(node.id, 0);
  while (queue.length) {
    const id = queue.shift()!;
    for (const target of outgoing.get(id) ?? []) {
      levels.set(target, Math.max(levels.get(target) ?? 0, (levels.get(id) ?? 0) + 1));
      incoming.set(target, (incoming.get(target) ?? 1) - 1);
      if (incoming.get(target) === 0) queue.push(target);
    }
  }

  const rows = new Map<number, string[]>();
  for (const node of nodes) {
    const level = levels.get(node.id) ?? 0;
    rows.set(level, [...(rows.get(level) ?? []), node.id]);
  }
  const positions = new Map<string, { x: number; y: number }>();
  for (const [level, ids] of rows) {
    ids.forEach((id, index) => positions.set(id, {
      x: 60 + level * 230 + index * 28,
      y: 60 + level * 110 + index * 150
    }));
  }
  return positions;
}
