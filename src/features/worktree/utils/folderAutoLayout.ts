import type { FolderEdge, FolderMemberNode } from "../types";
import { topologicalProjectOrder } from "./topologicalSort";

export function folderAutoLayout(
  nodes: FolderMemberNode[],
  edges: FolderEdge[]
): Map<string, { x: number; y: number }> {
  const order = topologicalProjectOrder(nodes, edges);
  const incoming = new Map(nodes.map((node) => [node.projectId, [] as string[]]));
  for (const edge of edges) incoming.get(edge.targetProjectId)?.push(edge.sourceProjectId);

  const rank = new Map<string, number>();
  for (const id of order) {
    rank.set(id, Math.max(0, ...(incoming.get(id) ?? []).map((source) => (rank.get(source) ?? 0) + 1)));
  }
  const rows = new Map<number, string[]>();
  for (const id of order) {
    const level = rank.get(id) ?? 0;
    rows.set(level, [...(rows.get(level) ?? []), id]);
  }

  const result = new Map<string, { x: number; y: number }>();
  for (const [level, ids] of rows) {
    ids.forEach((id, index) => result.set(id, {
      x: 80 + level * 230 + index * 28,
      y: 80 + level * 110 + index * 150
    }));
  }
  return result;
}
