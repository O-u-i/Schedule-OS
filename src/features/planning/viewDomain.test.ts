import { describe, expect, it } from "vitest";
import { capacitySummary, fixedMinutesInWeek, hasUnknownAppointmentDuration, nodeInWindow, observationWindow, overlapsWindow, partitionFocusNodes } from "./viewDomain";
import type { PlanNode } from "./types";

describe("planning views share one master", () => {
  it("keeps independent schedule and deadline anchors even outside a planned range", () => {
    const node = { node_type: "task", status: "not_started", planned_start: "2027-01-01", planned_end: "2027-01-02", scheduled_date: "2026-10-21", deadline: null } as PlanNode;
    const window = { start: "2026-10-21", end: "2026-10-27" };
    expect(nodeInWindow(node, window)).toBe(true);
    expect(partitionFocusNodes([node], "2026-10-21", window).today).toEqual([node]);
    expect(nodeInWindow({ ...node, scheduled_date: null, deadline: "2026-10-24" }, window)).toBe(true);
    expect(nodeInWindow({ ...node, scheduled_date: null }, window)).toBe(false);
  });
  it("separates the seven-day schedule from undated backlog without moving or completing work", () => {
    const task = (id: string, fields: Partial<PlanNode> = {}) => ({ id, node_type: "task", status: "not_started", planned_start: null, planned_end: null, scheduled_date: null, deadline: null, ...fields } as PlanNode);
    const nodes = [task("old-backlog"), task("ongoing", { planned_start: "2026-10-19", planned_end: "2026-10-28" }), task("appointment", { planned_start: "2026-10-21", appointment_start_minute: 540 }), task("later", { scheduled_date: "2026-10-23" }), task("end-only", { planned_end: "2026-10-25" }), task("future", { planned_start: "2027-01-01" }), task("completed", { status: "completed" }), task("completed-on-schedule", { status: "completed", scheduled_date: "2026-10-24" })];
    const original = structuredClone(nodes);
    const result = partitionFocusNodes(nodes, "2026-10-21", { start: "2026-10-21", end: "2026-10-27" });
    expect(result.today.map(node => node.id)).toEqual(["ongoing", "appointment"]);
    expect(result.upcoming.map(node => node.id)).toEqual(["later", "end-only", "completed-on-schedule"]);
    expect(result.unscheduled.map(node => node.id)).toEqual(["old-backlog"]);
    expect(nodes).toEqual(original);
  });
  it("does not declare capacity verified when legacy metadata could hide an appointment", () => {
    const node = { node_type: "task", status: "not_started", planned_start: null, planned_end: null, metadata_warning: "unreadable", appointment_start_minute: null } as PlanNode;
    const window = { start: "2026-10-19", end: "2026-10-25" };
    expect(hasUnknownAppointmentDuration([node], window)).toBe(true);
    expect(hasUnknownAppointmentDuration([{ ...node, planned_start: "2027-01-01" }], window)).toBe(false);
    expect(hasUnknownAppointmentDuration([{ ...node, status: "completed" }], window)).toBe(false);
  });
  it("uses rolling calendar windows with explicit inclusive dates", () => {
    expect(observationWindow("2026-10-19", "7d")).toEqual({ start: "2026-10-19", end: "2026-10-25" });
    expect(observationWindow("2026-10-19", "1m").end).toBe("2026-11-18");
    expect(observationWindow("2026-10-19", "3m").end).toBe("2027-01-18");
    expect(observationWindow("2026-10-19", "1y").end).toBe("2027-10-18");
    expect(observationWindow("2026-10-19", "3y").end).toBe("2029-10-18");
  });
  it("keeps unscheduled work visible but excludes non-overlapping intervals", () => {
    const window = observationWindow("2026-10-19", "7d");
    expect(overlapsWindow(null, null, window)).toBe(true);
    expect(overlapsWindow("2026-10-10", "2026-10-20", window)).toBe(true);
    expect(overlapsWindow("2026-11-01", null, window)).toBe(false);
  });
  it("never invents free hours or silently treats missing estimates as zero", () => {
    expect(capacitySummary(null, 60, 120, 180, false).status).toBe("unverified");
    expect(capacitySummary(1200, 60, 120, 180, true).status).toBe("unverified");
    expect(capacitySummary(600, 60, 120, 480, false)).toEqual({ status: "over", remainingMinutes: -60, usableMinutes: 420 });
    expect(capacitySummary(900, 60, 120, 480, false)).toEqual({ status: "within", remainingMinutes: 240, usableMinutes: 720 });
  });
  it("counts only active dated fixed intervals and merges overlaps", () => {
    expect(fixedMinutesInWeek([
      { day_of_week: 1, start_minute: 540, end_minute: 600, start_date: null, end_date: null, status: "active" },
      { day_of_week: 1, start_minute: 570, end_minute: 660, start_date: null, end_date: null, status: "active" },
      { day_of_week: 3, start_minute: 540, end_minute: 600, start_date: "2026-11-01", end_date: null, status: "active" }
    ], "2026-10-19")).toBe(120);
  });
});
