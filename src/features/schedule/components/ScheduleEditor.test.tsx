import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { Project } from "../../projects/domain";
import type { ProjectSchedule } from "../domain";

const scheduleService = vi.hoisted(() => ({
  listProjectNodes: vi.fn().mockResolvedValue([
    { id: "node-a", title: "阅读", status: "not_started", isOptional: false },
    { id: "node-b", title: "运动", status: "not_started", isOptional: false }
  ]),
  submitCheckIns: vi.fn().mockResolvedValue(undefined),
  submitActual: vi.fn(),
  update: vi.fn(),
  create: vi.fn(),
  cancel: vi.fn(),
  reactivate: vi.fn(),
  resetProjectProgress: vi.fn()
}));

vi.mock("../scheduleService", () => ({ scheduleService }));

import { ScheduleEditor } from "./ScheduleEditor";

const project: Project = {
  id: "project",
  name: "每日习惯",
  description: "",
  currentProgress: 50,
  progressMode: "average",
  progressSource: "work_tree",
  legacyProgress: 0,
  status: "active",
  color: "ocean",
  customColor: "#3778d4",
  projectType: "recurring",
  recurrenceKind: "interval",
  recurrenceValue: 1,
  recurrenceStartDate: "2026-08-01",
  recurrenceEndDate: null,
  recurrenceCount: null,
  recurrenceTrackingMode: "checkin",
  scheduledDays: 1,
  submittedDays: 0,
  averageActualIncrease: null,
  averageTargetVariance: null,
  archivedAt: null,
  nextScheduleDate: "2026-08-10",
  nextTargetProgress: null,
  createdAt: "2026-08-01T00:00:00.000Z",
  updatedAt: "2026-08-01T00:00:00.000Z"
};

const schedule: ProjectSchedule = {
  id: "schedule",
  projectId: project.id,
  projectName: project.name,
  projectColor: project.customColor,
  projectType: "recurring",
  recurrenceTrackingMode: "checkin",
  projectCurrentProgress: 50,
  workNodeId: null,
  workNodeTitle: null,
  scheduledDate: "2026-08-10",
  startProgress: 0,
  targetProgress: 0,
  actualProgress: null,
  actualSubmittedAt: null,
  note: "周期打卡",
  status: "planned",
  isRecurring: true,
  startNodeIds: [],
  targetNodeIds: [],
  actualNodeIds: [],
  actualNodeStatuses: {},
  checkInItems: [
    { id: "item-a", nodeId: "node-a", nodeTitle: "阅读", result: null, recordedAt: null },
    { id: "item-b", nodeId: "node-b", nodeTitle: "运动", result: null, recordedAt: null }
  ],
  createdAt: "2026-08-10T00:00:00.000Z",
  updatedAt: "2026-08-10T00:00:00.000Z"
};

describe("ScheduleEditor checkin mode", () => {
  it("exposes each check-in selection to assistive technology without recording it", async () => {
    const user = userEvent.setup();
    render(<ScheduleEditor project={project} scheduledDate={schedule.scheduledDate} schedule={schedule} onClose={vi.fn()} onSaved={vi.fn()} />);
    const reading = within(screen.getByRole("group", { name: "阅读打卡结果" }));
    const exercise = within(screen.getByRole("group", { name: "运动打卡结果" }));
    expect(reading.getByRole("button", { name: "未记录", pressed: true })).toBeInTheDocument();
    await user.click(reading.getByRole("button", { name: "该日已完成" }));
    expect(reading.getByRole("button", { name: "该日已完成", pressed: true })).toBeInTheDocument();
    expect(reading.getByRole("button", { name: "未记录", pressed: false })).toBeInTheDocument();
    expect(exercise.getByRole("button", { name: "未记录", pressed: true })).toBeInTheDocument();
    await user.click(reading.getByRole("button", { name: "该日未完成" }));
    expect(reading.getByRole("button", { name: "该日未完成", pressed: true })).toBeInTheDocument();
    await user.click(reading.getByRole("button", { name: "未记录" }));
    expect(reading.getByRole("button", { name: "未记录", pressed: true })).toBeInTheDocument();
    expect(scheduleService.submitCheckIns).not.toHaveBeenCalled();
  });
  it("shows three-state checkins instead of node milestone controls", async () => {
    const user = userEvent.setup();
    const onSaved = vi.fn();
    render(
      <ScheduleEditor
        project={project}
        scheduledDate={schedule.scheduledDate}
        schedule={schedule}
        onClose={vi.fn()}
        onSaved={onSaved}
      />
    );

    expect(screen.getByText("该日是否打卡完成")).toBeInTheDocument();
    expect(screen.queryByText(/今日目标节点/)).not.toBeInTheDocument();
    await user.click(screen.getAllByRole("button", { name: "该日已完成" })[0]);
    await user.click(screen.getByRole("button", { name: "保存打卡" }));
    expect(scheduleService.submitCheckIns).toHaveBeenCalledWith("schedule", "2026-08-10", {
      "item-a": "completed",
      "item-b": null
    });
    expect(onSaved).toHaveBeenCalled();
  });
});
