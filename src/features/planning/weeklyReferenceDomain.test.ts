import { describe, expect, it } from "vitest";
import { buildLegacyReferenceWeek, DEFAULT_LEGACY_REFERENCE_TEMPLATE, layoutReferencePeriods, buildReferenceWeek, type ReferencePeriod } from "./weeklyReferenceDomain";
import type { FixedConstraint } from "./types";

const early: FixedConstraint = { id: "early", title: "Early class", day_of_week: 1, start_minute: 480, end_minute: 600, start_date: null, end_date: null, status: "active" };
describe("legacy template compatibility", () => {
  it("starts at 07:30 then runs before breakfast while protecting the previous night's sleep", () => {
    const days = buildLegacyReferenceWeek([], "2026-10-21", { ...DEFAULT_LEGACY_REFERENCE_TEMPLATE, runningDays: [1, 2, 3, 4, 5, 6, 7] });
    for (const day of days) {
      expect(day.periods.find(item => item.id === "morning")).toMatchObject({ title: "起床与洗漱", start: 450, end: 465 });
      expect(day.periods.find(item => item.id === "running")).toMatchObject({ start: 465, end: 495 });
      expect(day.periods.find(item => item.id === "breakfast")).toMatchObject({ start: 495, end: 525 });
      expect(day.periods.find(item => item.id === "winddown")).toMatchObject({ start: 1320, end: 1350 });
      expect(day.periods.find(item => item.id === "rest")).toMatchObject({ start: 1350, end: 1440 });
    }
  });
  it("keeps the morning sequence out of the early-class preparation window", () => {
    const monday = buildLegacyReferenceWeek([early], "2026-10-21", { ...DEFAULT_LEGACY_REFERENCE_TEMPLATE, runningDays: [1] })[0];
    const preparation = monday.periods.find(item => item.id === "early-preparation");
    const running = monday.periods.find(item => item.id === "running");
    const breakfast = monday.periods.find(item => item.id === "breakfast");
    expect(preparation).toMatchObject({ start: 435, end: 480 });
    expect(running?.start).toBeGreaterThanOrEqual(600);
    expect(breakfast?.start).toBeGreaterThanOrEqual(running!.end);
  });
  it("keeps reference times stable beside temporary appointments and flags conflicts", () => {
    const appointment: ReferencePeriod & { date: string } = { id: "meeting", title: "Meeting", date: "2026-10-21", start: 1140, end: 1200, kind: "agenda", lane: 0, lanes: 1 };
    const days = buildLegacyReferenceWeek([], "2026-10-21", DEFAULT_LEGACY_REFERENCE_TEMPLATE, [appointment]);
    for (const day of days) {
      const english = day.periods.find(item => item.id === "english")!;
      expect(english.end - english.start).toBe(60);
      expect(english).toMatchObject({ start: 1140, end: 1200 });
      expect(day.periods.filter(item => item.id !== "english" && item.kind !== "agenda").every(item => english.end <= item.start || english.start >= item.end)).toBe(true);
    }
    expect(days[2].overlaps).toBe(true);
    expect(days[6].periods.find(item => item.id === "weekend-quiz")).toMatchObject({ title: "周末小考（可调示例）", end: 930, start: 900 });
    const full = buildLegacyReferenceWeek([early, { ...early, id: "full", start_minute: 0, end_minute: 1440 }], "2026-10-21")[0];
    expect(full.periods.some(item => item.id === "english")).toBe(false);
    expect(full.unavailable).toContain("背英语（1小时）");
  });
  it("protects nine hours of sleep and a separate thirty-minute onset including Sunday before an early Monday", () => {
    const days = buildLegacyReferenceWeek([early], "2026-10-21");
    const sunday = days[6];
    expect(sunday.periods.find(item => item.id === "winddown")).toMatchObject({ start: 1290, end: 1320 });
    expect(sunday.periods.find(item => item.id === "rest")).toMatchObject({ start: 1320, end: 1440 });
    expect(days[0].periods.find(item => item.id === "sleep-morning")).toMatchObject({ start: 0, end: 420 });
    expect(days[0].sleepMinutes).toBe(540);
    expect(days[0].sleepLatencyMinutes).toBe(30);
  });
  it("renders overnight legacy sleep on its actual dates across Sunday and Monday", () => {
    const constraints = [{ ...early, start_minute: 450 }];
    const sunday = buildLegacyReferenceWeek(constraints, "2026-10-19")[6];
    const monday = buildLegacyReferenceWeek(constraints, "2026-10-26")[0];
    expect(sunday.periods.find(item => item.id === "rest")).toMatchObject({ start: 1290, end: 1440 });
    expect(monday.periods.find(item => item.id === "sleep-morning")).toMatchObject({ start: 0, end: 390 });
  });
  it("allows a weekday wake override, required running and fitness, but no mandatory ball sport", () => {
    const days = buildLegacyReferenceWeek([], "2026-10-21", { ...DEFAULT_LEGACY_REFERENCE_TEMPLATE, weekdayWake: { 1: 420 } });
    expect(days[0].periods.find(item => item.id === "morning")?.start).toBe(420);
    expect(days.filter(day => day.periods.some(item => item.id === "running")).map(day => day.date)).toEqual(DEFAULT_LEGACY_REFERENCE_TEMPLATE.runningDays.map(day => days[day - 1].date));
    expect(days.filter(day => day.periods.some(item => item.id === "fitness")).map(day => day.date)).toEqual(DEFAULT_LEGACY_REFERENCE_TEMPLATE.fitnessDays.map(day => days[day - 1].date));
    expect(days.some(day => day.periods.some(item => item.id === "running"))).toBe(true);
    expect(days.some(day => day.periods.some(item => item.id === "fitness"))).toBe(true);
    expect(days.flatMap(day => day.periods).some(item => item.id === "ball")).toBe(false);
  });
  it("moves a required routine item between dates with an exact saved time", () => {
    const template = { ...DEFAULT_LEGACY_REFERENCE_TEMPLATE, periodOverrides: { "2026-10-24:running": -1, "2026-10-20:running": 480 } };
    const days = buildLegacyReferenceWeek([], "2026-10-21", template);
    expect(days[1].periods.find(item => item.id === "running")).toMatchObject({ start: 480, end: 510 });
    expect(days[5].periods.some(item => item.id === "running")).toBe(false);
  });
  it("keeps adjacent periods full width instead of inventing visual overlap", () => {
    const days = buildLegacyReferenceWeek([{ ...early, start_minute: 720, end_minute: 840 }], "2026-10-21");
    expect(days[0].periods.find(item => item.id === "early")?.lanes).toBe(1);
    expect(days[0].periods.find(item => item.id === "lunch")?.lanes).toBe(1);
    const period: ReferencePeriod = { id: "a", title: "Class", start: 480, end: 600, kind: "fixed", lane: 0, lanes: 1 };
    const layout = layoutReferencePeriods([period, { ...period, id: "overlap", start: 540 }, { ...period, id: "next", start: 600, end: 660 }]);
    expect(layout.periods.find(item => item.id === "next")).toMatchObject({ lane: 0, lanes: 1 });
  });
  it("clips late-wake sleep and onset intervals without invalid or inflated geometry", () => {
    const days = buildLegacyReferenceWeek([], "2026-10-21", { ...DEFAULT_LEGACY_REFERENCE_TEMPLATE, wake: 1200, weekdayWake: {} });
    for (const day of days) {
      expect(day.periods.every(item => item.start >= 0 && item.end <= 1440 && item.end > item.start)).toBe(true);
      expect(day.periods.filter(item => item.title.startsWith("睡眠")).reduce((total, item) => total + item.end - item.start, 0)).toBe(540);
      expect(day.periods.filter(item => item.title === "入睡缓冲").reduce((total, item) => total + item.end - item.start, 0)).toBe(30);
    }
    expect(days[0].periods.find(item => item.id === "sleep-after-7")).toMatchObject({ start: 660, end: 1200 });
  });
  it("shows both a known meeting and an unknown-end point inside a fixed class as conflicts", () => {
    const fixed: ReferencePeriod = { id: "course", title: "Class", start: 720, end: 840, kind: "fixed", lane: 0, lanes: 1 };
    const meeting: ReferencePeriod = { id: "one-off", title: "One-time meeting", start: 750, end: 750, endUnknown: true, kind: "agenda", lane: 0, lanes: 1 };
    const point = layoutReferencePeriods([fixed, meeting]);
    expect(point.overlaps).toBe(true);
    expect(point.periods.every(item => item.lanes === 2)).toBe(true);
    expect(point.periods.find(item => item.id === "one-off")?.end).toBe(750);
    expect(layoutReferencePeriods([fixed, meeting, { ...meeting, id: "other-one-off" }]).periods.map(item => item.lanes)).toEqual([3, 3, 3]);
    expect(layoutReferencePeriods([fixed, { ...meeting, end: 840, endUnknown: false }]).overlaps).toBe(true);
    expect(layoutReferencePeriods(point.periods).periods.map(item => item.lane)).toEqual(point.periods.map(item => item.lane));
  });
});

describe("custom weekly reference", () => {
  it("places an early Sunday block on Sunday itself, without shifting a dated appointment or showing a parked block", () => {
    const date = "2026-11-01";
    const blocks = [
      { id: "overnight", title: "Synthetic overnight", days: [7], start: 30, end: 90, parked: false },
      { id: "parked", title: "Synthetic parked", days: [1, 7], start: 90, end: 150, parked: true }
    ];
    const appointment: ReferencePeriod & { date: string } = {
      id: "event", title: "Synthetic one-time event", date, start: 60, end: 60, endUnknown: true, kind: "agenda", lane: 0, lanes: 1
    };
    const current = buildReferenceWeek([], date, blocks, [appointment]);
    expect(current.slice(0, 6).every(day => day.periods.length === 0)).toBe(true);
    expect(current[6]).toMatchObject({ date, overlaps: true, periods: [
      { id: "overnight", start: 30, end: 90, lanes: 2 },
      { id: "event", start: 60, end: 60, lanes: 2 }
    ] });
    const next = buildReferenceWeek([], "2026-11-08", blocks, [appointment]);
    expect(next[6]).toMatchObject({ date: "2026-11-08", overlaps: false, periods: [{ id: "overnight", start: 30, end: 90, lanes: 1 }] });
  });
});
