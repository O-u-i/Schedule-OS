import { describe, expect, it } from "vitest";
import { removeNodeAndConnectedEdges, validateNewEdge, wouldCreateDependencyCycle } from "./validateGraph";

const edges = [
  { id: "ab", sourceNodeId: "a", targetNodeId: "b", relationType: "dependency" as const },
  { id: "bc", sourceNodeId: "b", targetNodeId: "c", relationType: "parallel" as const }
];

describe("graph validation", () => {
  it("detects dependency cycles but ignores reference edges", () => {
    expect(wouldCreateDependencyCycle(edges, "c", "a")).toBe(true);
    expect(() => validateNewEdge(edges, "c", "a", "dependency")).toThrow("依赖循环");
    expect(() => validateNewEdge(edges, "c", "a", "reference")).not.toThrow();
  });

  it("rejects self and duplicate edges", () => {
    expect(() => validateNewEdge(edges, "a", "a", "sequence")).toThrow("自身");
    expect(() => validateNewEdge(edges, "a", "b", "dependency")).toThrow("已经存在");
  });

  it("removes all edges connected to a deleted node", () => {
    const result = removeNodeAndConnectedEdges([{ id: "a" }, { id: "b" }, { id: "c" }], edges, "b");
    expect(result.nodes.map((item) => item.id)).toEqual(["a", "c"]);
    expect(result.edges).toEqual([]);
  });
});
