import { describe, expect, it } from "vitest";
import type { FolderEdge, FolderMemberNode } from "../types";
import { folderAutoLayout } from "./folderAutoLayout";

describe("folderAutoLayout", () => {
  it("uses the same alternating snake layout as project nodes", () => {
    const nodes = Array.from({ length: 8 }, (_, index) => ({
      folderId: "f",
      projectId: `p${index}`,
      positionX: 0,
      positionY: 0,
      width: 180,
      height: 72
    })) as FolderMemberNode[];
    const edges = Array.from({ length: 7 }, (_, index) => ({
      id: `e${index}`,
      folderId: "f",
      sourceProjectId: `p${index}`,
      targetProjectId: `p${index + 1}`
    })) as FolderEdge[];
    const result = folderAutoLayout(nodes, edges);
    expect(result.get("p0")).toEqual({ x: 60, y: 60 });
    expect(result.get("p3")!.y).toBeGreaterThan(result.get("p0")!.y);
    expect(result.get("p4")!.x).toBeGreaterThan(result.get("p3")!.x);
    expect(result.get("p4")!.y).toEqual(result.get("p3")!.y);
    expect(result.get("p7")!.y).toEqual(result.get("p0")!.y);
  });
});
