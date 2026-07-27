import { describe, expect, it } from "vitest";
import type { WorkEdge, WorkNode } from "../types";
import { autoLayout } from "./autoLayout";

describe("autoLayout", () => {
  it.each([20, 100, 300])("lays out %i nodes without recursion", (count) => {
    const nodes = Array.from({ length: count }, (_, index) => ({
      id: `n${index}`,
      positionX: 0,
      positionY: 0
    })) as WorkNode[];
    const edges = Array.from({ length: count - 1 }, (_, index) => ({
      id: `e${index}`,
      sourceNodeId: `n${index}`,
      targetNodeId: `n${index + 1}`,
      relationType: "sequence"
    })) as WorkEdge[];
    const positions = autoLayout(nodes, edges);
    expect(positions.size).toBe(count);
    expect(positions.get(`n${count - 1}`)!.x).toBeGreaterThan(0);
    expect(positions.get(`n${count - 1}`)!.y).toBeGreaterThan(0);
  });
});
