import { describe, expect, it } from "vitest";
import {
  canSubmitActual,
  isScheduleSnapshotStale,
  normalizeScheduleDraft,
  validateActualProgress
} from "./domain";

describe("schedule domain", () => {
  it("accepts a target equal to or above the start", () => {
    expect(
      normalizeScheduleDraft({
        projectId: "project",
        scheduledDate: "2026-07-27",
        startProgress: 20,
        targetProgress: 35,
        note: " 阶段目标 "
      })
    ).toMatchObject({ startProgress: 20, targetProgress: 35, note: "阶段目标" });
  });

  it("rejects a target below the start", () => {
    expect(() =>
      normalizeScheduleDraft({
        projectId: "project",
        scheduledDate: "2026-07-27",
        startProgress: 50,
        targetProgress: 40,
        note: ""
      })
    ).toThrow("目标进度不能低于起始进度");
  });

  it("allows actual progress to regress or exceed the target", () => {
    expect(validateActualProgress(10)).toBe(10);
    expect(validateActualProgress(100)).toBe(100);
  });

  it("only allows actual submission on or after the scheduled day", () => {
    expect(canSubmitActual("2026-07-27", "2026-07-27")).toBe(true);
    expect(canSubmitActual("2026-07-26", "2026-07-27")).toBe(true);
    expect(canSubmitActual("2026-07-28", "2026-07-27")).toBe(false);
  });

  it("flags a planned snapshot that differs from current progress", () => {
    expect(isScheduleSnapshotStale({ status: "planned", startProgress: 20 }, 30)).toBe(true);
    expect(isScheduleSnapshotStale({ status: "submitted", startProgress: 20 }, 30)).toBe(false);
  });
});
