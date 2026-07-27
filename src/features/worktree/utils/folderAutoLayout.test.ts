import { describe, expect, it } from "vitest";
import type { FolderEdge, FolderMemberNode } from "../types";
import { folderAutoLayout } from "./folderAutoLayout";

describe("folderAutoLayout", () => {
  it("places a dependency chain diagonally toward the bottom-right", () => {
    const nodes = [
      { folderId: "f", projectId: "a", positionX: 0, positionY: 0 },
      { folderId: "f", projectId: "b", positionX: 0, positionY: 0 },
      { folderId: "f", projectId: "c", positionX: 0, positionY: 0 }
    ] as FolderMemberNode[];
    const edges = [
      { id: "ab", folderId: "f", sourceProjectId: "a", targetProjectId: "b" },
      { id: "bc", folderId: "f", sourceProjectId: "b", targetProjectId: "c" }
    ] as FolderEdge[];
    const result = folderAutoLayout(nodes, edges);
    expect(result.get("b")!.x).toBeGreaterThan(result.get("a")!.x);
    expect(result.get("b")!.y).toBeGreaterThan(result.get("a")!.y);
    expect(result.get("c")!.x).toBeGreaterThan(result.get("b")!.x);
    expect(result.get("c")!.y).toBeGreaterThan(result.get("b")!.y);
  });
});
