import type { FolderEdge, FolderMemberNode } from "../types";
import { topologicalProjectOrder } from "./topologicalSort";
import { snakeLayout } from "./snakeLayout";

export function folderAutoLayout(
  nodes: FolderMemberNode[],
  edges: FolderEdge[]
): Map<string, { x: number; y: number }> {
  const order = topologicalProjectOrder(nodes, edges);
  return snakeLayout(
    nodes.map((node) => ({ id: node.projectId, width: node.width, height: node.height })),
    order
  );
}
