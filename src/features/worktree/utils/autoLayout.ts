import type { WorkEdge, WorkNode } from "../types";
import { snakeLayout } from "./snakeLayout";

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

  const queue = nodes.filter((node) => incoming.get(node.id) === 0).map((node) => node.id);
  const orderedIds: string[] = [];
  while (queue.length) {
    const id = queue.shift()!;
    orderedIds.push(id);
    for (const target of outgoing.get(id) ?? []) {
      incoming.set(target, (incoming.get(target) ?? 1) - 1);
      if (incoming.get(target) === 0) queue.push(target);
    }
  }

  const seen = new Set(orderedIds);
  for (const node of nodes) if (!seen.has(node.id)) orderedIds.push(node.id);

  return snakeLayout(
    nodes.map((node) => ({ id: node.id, width: node.width, height: node.height })),
    orderedIds
  );
}
