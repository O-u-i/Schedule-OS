import { AppError } from "../../../shared/errors";
import type { FolderEdge, FolderMemberNode } from "../types";

function compareNodes(a: FolderMemberNode, b: FolderMemberNode): number {
  return a.positionX - b.positionX
    || a.positionY - b.positionY
    || a.projectId.localeCompare(b.projectId);
}

export function topologicalProjectOrder(
  nodes: FolderMemberNode[],
  edges: FolderEdge[]
): string[] {
  const byId = new Map(nodes.map((node) => [node.projectId, node]));
  const indegree = new Map(nodes.map((node) => [node.projectId, 0]));
  const outgoing = new Map(nodes.map((node) => [node.projectId, [] as string[]]));

  for (const edge of edges) {
    if (!byId.has(edge.sourceProjectId) || !byId.has(edge.targetProjectId)) {
      throw new AppError("文件夹连线包含不属于该文件夹的项目。");
    }
    indegree.set(edge.targetProjectId, (indegree.get(edge.targetProjectId) ?? 0) + 1);
    outgoing.get(edge.sourceProjectId)?.push(edge.targetProjectId);
  }

  const order: string[] = [];
  let ready = nodes.filter((node) => indegree.get(node.projectId) === 0).sort(compareNodes);
  while (ready.length > 0) {
    const currentLevel = ready;
    ready = [];
    for (const node of currentLevel) {
      order.push(node.projectId);
      for (const targetId of outgoing.get(node.projectId) ?? []) {
        const next = (indegree.get(targetId) ?? 0) - 1;
        indegree.set(targetId, next);
        if (next === 0) ready.push(byId.get(targetId)!);
      }
    }
    ready.sort(compareNodes);
  }

  if (order.length !== nodes.length) {
    throw new AppError("文件夹工作树不能包含循环依赖。");
  }
  return order;
}

export function wouldCreateFolderCycle(
  nodes: FolderMemberNode[],
  edges: FolderEdge[],
  sourceProjectId: string,
  targetProjectId: string
): boolean {
  const probe: FolderEdge = {
    id: "__probe__",
    folderId: nodes[0]?.folderId ?? "",
    sourceProjectId,
    targetProjectId,
    createdAt: "",
    updatedAt: ""
  };
  try {
    topologicalProjectOrder(nodes, [...edges, probe]);
    return false;
  } catch {
    return true;
  }
}
