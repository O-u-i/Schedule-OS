import { describe, expect, it } from "vitest";
import { groupTodayTasks, normalizeTaskDraft, type Task, type TaskDraft } from "./domain";

const draft = (overrides: Partial<TaskDraft> = {}): TaskDraft => ({
  title: "  完成计划  ",
  description: "  说明  ",
  taskDate: "2026-07-27",
  startTime: "",
  endTime: "",
  status: "todo",
  progress: 0,
  projectId: "",
  ...overrides
});

const task = (id: string, taskDate: string, status: Task["status"]): Task => ({
  id,
  title: id,
  description: "",
  taskDate,
  startTime: null,
  endTime: null,
  status,
  progress: status === "completed" ? 100 : 0,
  projectId: null,
  projectName: null,
  createdAt: "",
  updatedAt: ""
});

describe("task domain rules", () => {
  it("normalizes optional values and whitespace", () => {
    expect(normalizeTaskDraft(draft())).toMatchObject({
      title: "完成计划",
      description: "说明",
      startTime: null,
      endTime: null,
      projectId: null
    });
  });

  it("requires start and end time together", () => {
    expect(() => normalizeTaskDraft(draft({ startTime: "10:00" }))).toThrow(
      "开始时间和结束时间必须同时填写"
    );
  });

  it("rejects end time before start time", () => {
    expect(() =>
      normalizeTaskDraft(draft({ startTime: "11:00", endTime: "10:00" }))
    ).toThrow("结束时间必须晚于开始时间");
  });

  it("keeps status and progress consistent", () => {
    expect(normalizeTaskDraft(draft({ status: "completed", progress: 35 }))).toMatchObject({
      status: "completed",
      progress: 100
    });
    expect(normalizeTaskDraft(draft({ status: "in_progress", progress: 100 }))).toMatchObject({
      status: "completed",
      progress: 100
    });
  });

  it("groups overdue, pending and completed tasks", () => {
    const grouped = groupTodayTasks(
      [
        task("overdue", "2026-07-26", "todo"),
        task("old done", "2026-07-26", "completed"),
        task("today", "2026-07-27", "in_progress"),
        task("done", "2026-07-27", "completed")
      ],
      "2026-07-27"
    );
    expect(grouped.overdue.map(({ id }) => id)).toEqual(["overdue"]);
    expect(grouped.pending.map(({ id }) => id)).toEqual(["today"]);
    expect(grouped.completed.map(({ id }) => id)).toEqual(["done"]);
  });
});

