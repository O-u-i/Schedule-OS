import { describe, expect, it } from "vitest";
import type { FolderEdge, FolderMemberNode } from "../types";
import { topologicalProjectOrder, wouldCreateFolderCycle } from "./topologicalSort";

function node(projectId: string, x: number, y: number): FolderMemberNode {
  return {
    folderId: "f",
    projectId,
    name: projectId,
    description: "",
    status: "active",
    color: "ocean",
    customColor: "#3778d4",
    projectType: "long_term",
    currentProgress: 0,
    positionX: x,
    positionY: y,
    width: 190,
    height: 90,
    createdAt: "",
    updatedAt: ""
  };
}

function edge(sourceProjectId: string, targetProjectId: string): FolderEdge {
  return {
    id: `${sourceProjectId}-${targetProjectId}`,
    folderId: "f",
    sourceProjectId,
    targetProjectId,
    createdAt: "",
    updatedAt: ""
  };
}

describe("folder topological order", () => {
  it("orders a linear dependency chain", () => {
    expect(topologicalProjectOrder(
      [node("c", 0, 0), node("a", 0, 0), node("b", 0, 0)],
      [edge("a", "b"), edge("b", "c")]
    )).toEqual(["a", "b", "c"]);
  });

  it("sorts parallel nodes by x, y and project id", () => {
    expect(topologicalProjectOrder(
      [node("z", 50, 10), node("b", 10, 20), node("a", 10, 20)],
      []
    )).toEqual(["a", "b", "z"]);
  });

  it("rejects cycles and projects outside the folder", () => {
    const nodes = [node("a", 0, 0), node("b", 0, 0)];
    const edges = [edge("a", "b")];
    expect(wouldCreateFolderCycle(nodes, edges, "b", "a")).toBe(true);
    expect(() => topologicalProjectOrder(nodes, [edge("a", "outside")])).toThrow("不属于该文件夹");
  });
});
