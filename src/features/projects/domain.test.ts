import { describe, expect, it } from "vitest";
import { normalizeProjectDraft } from "./domain";

describe("project domain", () => {
  it("normalizes a valid project", () => {
    expect(
      normalizeProjectDraft({
        name: "  长期项目  ",
        description: "  说明  ",
        status: "active",
        color: "ocean",
        customColor: "#3778d4",
        projectType: "long_term",
        recurrenceKind: null,
        recurrenceValue: null,
        recurrenceStartDate: null,
        recurrenceEndDate: null,
        recurrenceCount: null
      })
    ).toEqual({
      name: "长期项目",
      description: "说明",
      status: "active",
      color: "ocean",
      customColor: "#3778d4",
      projectType: "long_term",
      recurrenceKind: null,
      recurrenceValue: null,
      recurrenceStartDate: null,
      recurrenceEndDate: null,
      recurrenceCount: null
    });
  });

  it("requires a project name", () => {
    expect(() =>
      normalizeProjectDraft({
        name: "   ",
        description: "",
        status: "active",
        color: "ocean",
        customColor: "#3778d4",
        projectType: "long_term",
        recurrenceKind: null,
        recurrenceValue: null,
        recurrenceStartDate: null,
        recurrenceEndDate: null,
        recurrenceCount: null
      })
    ).toThrow("请输入项目名称");
  });

  it("requires recurrence end date and count to be mutually exclusive", () => {
    expect(() =>
      normalizeProjectDraft({
        name: "课程",
        description: "",
        status: "active",
        color: "ocean",
        customColor: "#3778d4",
        projectType: "recurring",
        recurrenceKind: "weekly",
        recurrenceValue: 1,
        recurrenceStartDate: "2026-07-01",
        recurrenceEndDate: "2026-12-31",
        recurrenceCount: 12
      })
    ).toThrow("只能填写一个");
  });
});
