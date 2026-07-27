import { AppError } from "../../../shared/errors";
import type { WorkEdge } from "../types";

type GraphEdge = Pick<
  WorkEdge,
  "id" | "sourceNodeId" | "targetNodeId" | "relationType"
>;

export function wouldCreateDependencyCycle(
  edges: GraphEdge[],
  sourceNodeId: string,
  targetNodeId: string
): boolean {
  const adjacency = new Map<string, string[]>();
  for (const edge of edges) {
    if (edge.relationType === "reference") continue;
    adjacency.set(edge.sourceNodeId, [
      ...(adjacency.get(edge.sourceNodeId) ?? []),
      edge.targetNodeId
    ]);
  }
  adjacency.set(sourceNodeId, [
    ...(adjacency.get(sourceNodeId) ?? []),
    targetNodeId
  ]);

  const stack = [targetNodeId];
  const visited = new Set<string>();
  while (stack.length) {
    const current = stack.pop()!;
    if (current === sourceNodeId) return true;
    if (visited.has(current)) continue;
    visited.add(current);
    stack.push(...(adjacency.get(current) ?? []));
  }
  return false;
}

export function validateNewEdge(
  edges: GraphEdge[],
  sourceNodeId: string,
  targetNodeId: string,
  relationType: GraphEdge["relationType"]
): void {
  if (sourceNodeId === targetNodeId) {
    throw new AppError("节点不能连接到自身。");
  }
  if (
    edges.some(
      (edge) =>
        edge.sourceNodeId === sourceNodeId &&
        edge.targetNodeId === targetNodeId &&
        edge.relationType === relationType
    )
  ) {
    throw new AppError("这条关系已经存在。");
  }
  if (
    relationType !== "reference" &&
    wouldCreateDependencyCycle(edges, sourceNodeId, targetNodeId)
  ) {
    throw new AppError("该连接会形成依赖循环，请改用“仅参考”关系或调整方向。");
  }
}

export function removeNodeAndConnectedEdges<T extends { id: string }>(
  nodes: T[],
  edges: GraphEdge[],
  nodeId: string
) {
  return {
    nodes: nodes.filter((node) => node.id !== nodeId),
    edges: edges.filter(
      (edge) => edge.sourceNodeId !== nodeId && edge.targetNodeId !== nodeId
    )
  };
}
