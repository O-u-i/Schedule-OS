import { describe, expect, it } from "vitest";
import { normalizeProjectDraft, PROJECT_COLOR_PRESETS } from "./domain";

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
        recurrenceCount: null,
        recurrenceTrackingMode: "node"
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
      recurrenceCount: null,
      recurrenceTrackingMode: "node"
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
        recurrenceCount: null,
        recurrenceTrackingMode: "node"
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
        recurrenceCount: 12,
        recurrenceTrackingMode: "node"
      })
    ).toThrow("只能填写一个");
  });

  it("keeps checkin mode for recurring projects and resets long-term projects to node mode", () => {
    const recurring = normalizeProjectDraft({
      name: "每日阅读",
      description: "",
      status: "active",
      color: "ocean",
      customColor: "#3778d4",
      projectType: "recurring",
      recurrenceKind: "interval",
      recurrenceValue: 1,
      recurrenceStartDate: "2026-08-11",
      recurrenceEndDate: null,
      recurrenceCount: null,
      recurrenceTrackingMode: "checkin"
    });
    expect(recurring.recurrenceTrackingMode).toBe("checkin");
    expect(normalizeProjectDraft({
      ...recurring,
      projectType: "long_term",
      recurrenceKind: null,
      recurrenceValue: null,
      recurrenceStartDate: null,
      recurrenceTrackingMode: "checkin"
    }).recurrenceTrackingMode).toBe("node");
  });

  it("offers 18 unique custom color presets without extending the legacy enum", () => {
    expect(PROJECT_COLOR_PRESETS).toHaveLength(18);
    expect(new Set(PROJECT_COLOR_PRESETS.map((preset) => preset.hex)).size).toBe(18);
    expect(PROJECT_COLOR_PRESETS.every((preset) => /^#[0-9A-F]{6}$/i.test(preset.hex))).toBe(true);
  });
});
