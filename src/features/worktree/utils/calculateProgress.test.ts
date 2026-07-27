import { describe, expect, it } from "vitest";
import { calculateProgress } from "./calculateProgress";

function node(
  id: string,
  status: "not_started" | "in_progress" | "completed" | "blocked" | "skipped",
  weight = 1,
  includeInProgress = true
) {
  return { id, status, weight, includeInProgress };
}

describe("calculateProgress", () => {
  it("returns zero for an empty or fully excluded tree", () => {
    expect(calculateProgress([], "average")).toBe(0);
    expect(calculateProgress([node("a", "skipped"), node("b", "completed", 1, false)], "weighted")).toBe(0);
  });

  it("calculates average node progress and rounds reasonably", () => {
    expect(calculateProgress([
      node("a", "completed"),
      node("b", "completed"),
      node("c", "in_progress")
    ], "average")).toBe(67);
  });

  it("calculates weighted progress and falls back for invalid weights", () => {
    expect(calculateProgress([
      node("a", "completed", 3),
      node("b", "blocked", 1)
    ], "weighted")).toBe(75);
    expect(calculateProgress([
      node("a", "completed", Number.NaN),
      node("b", "not_started", -4)
    ], "weighted")).toBe(50);
  });

  it("counts each node once regardless of graph connectivity", () => {
    const nodes = [node("shared", "completed", 3), node("other", "not_started", 1)];
    expect(calculateProgress(nodes, "weighted")).toBe(75);
  });
});
