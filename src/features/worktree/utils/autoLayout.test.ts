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

  it("places a sequence in alternating snake columns", () => {
    const nodes = Array.from({ length: 8 }, (_, index) => ({
      id: `n${index}`,
      positionX: 0,
      positionY: 0,
      width: 180,
      height: 72
    })) as WorkNode[];
    const edges = Array.from({ length: 7 }, (_, index) => ({
      id: `e${index}`,
      sourceNodeId: `n${index}`,
      targetNodeId: `n${index + 1}`,
      relationType: "sequence"
    })) as WorkEdge[];

    const positions = autoLayout(nodes, edges);

    expect(positions.get("n0")).toEqual({ x: 60, y: 60 });
    expect(positions.get("n3")!.y).toBeGreaterThan(positions.get("n0")!.y);
    expect(positions.get("n4")!.x).toBeGreaterThan(positions.get("n3")!.x);
    expect(positions.get("n4")!.y).toEqual(positions.get("n3")!.y);
    expect(positions.get("n7")!.y).toEqual(positions.get("n0")!.y);
    expect(positions.get("n4")!.x - positions.get("n3")!.x).toBe(380);
    expect(positions.get("n3")!.y - positions.get("n0")!.y).toBe(534);
  });
});
