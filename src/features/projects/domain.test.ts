import { describe, expect, it } from "vitest";
import { calculateProjectProgress, normalizeProjectDraft } from "./domain";

describe("project domain rules", () => {
  it("calculates an equal weighted rounded progress", () => {
    expect(calculateProjectProgress([])).toBe(0);
    expect(calculateProjectProgress([0, 50, 100])).toBe(50);
    expect(calculateProjectProgress([33, 34])).toBe(34);
  });

  it("requires a project name", () => {
    expect(() => normalizeProjectDraft({ name: "   ", description: "" })).toThrow(
      "请输入项目名称"
    );
  });
});

