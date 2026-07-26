import { describe, expect, it } from "vitest";
import { normalizeProjectDraft } from "./domain";

describe("project domain", () => {
  it("normalizes a valid project", () => {
    expect(
      normalizeProjectDraft({
        name: "  长期项目  ",
        description: "  说明  ",
        status: "active",
        color: "ocean"
      })
    ).toEqual({
      name: "长期项目",
      description: "说明",
      status: "active",
      color: "ocean"
    });
  });

  it("requires a project name", () => {
    expect(() =>
      normalizeProjectDraft({
        name: "   ",
        description: "",
        status: "active",
        color: "ocean"
      })
    ).toThrow("请输入项目名称");
  });
});
