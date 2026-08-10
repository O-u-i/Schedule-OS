import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { monthGrid } from "../../../shared/dates";
import { MonthCalendar } from "./MonthCalendar";
import type { ProjectSchedule } from "../domain";

function schedule(index: number): ProjectSchedule {
  return {
    id: `schedule-${index}`,
    projectId: `project-${index}`,
    projectName: `项目${index}`,
    projectColor: "#3778d4",
    projectType: "long_term",
    recurrenceTrackingMode: "node",
    projectCurrentProgress: 0,
    workNodeId: null,
    workNodeTitle: null,
    scheduledDate: "2026-07-27",
    startProgress: 0,
    targetProgress: 10,
    actualProgress: null,
    actualSubmittedAt: null,
    note: "",
    status: "planned",
    isRecurring: false,
    startNodeIds: [],
    targetNodeIds: [`node-${index}`],
    actualNodeIds: [],
    actualNodeStatuses: {},
    checkInItems: [],
    createdAt: "2026-07-01T00:00:00.000Z",
    updatedAt: "2026-07-01T00:00:00.000Z"
  };
}

describe("MonthCalendar drag feedback", () => {
  it("marks every date as a target and raises the hovered date", () => {
    const range = monthGrid(new Date(2026, 6, 15));
    const { container } = render(
      <MonthCalendar
        range={range}
        byDate={new Map()}
        selectedDate="2026-07-27"
        onSelectDate={vi.fn()}
        onOpenSchedule={vi.fn()}
        dragging
        pointerOverDate="2026-07-27"
        dropPulseDate=""
        animated
      />
    );
    const hovered = container.querySelector<HTMLElement>(
      '[data-schedule-date="2026-07-27"]'
    );
    expect(hovered).toHaveClass("is-drop-target", "is-drag-over");
    expect(screen.getAllByLabelText(/选择/)).toHaveLength(42);
  });

  it("adds release feedback to the dropped date", () => {
    const range = monthGrid(new Date(2026, 6, 15));
    const { container } = render(
      <MonthCalendar
        range={range}
        byDate={new Map()}
        selectedDate="2026-07-27"
        onSelectDate={vi.fn()}
        onOpenSchedule={vi.fn()}
        dragging={false}
        pointerOverDate=""
        dropPulseDate="2026-07-27"
        animated
      />
    );
    expect(
      container.querySelector('[data-schedule-date="2026-07-27"]')
    ).toHaveClass("is-drop-pulse");
  });

  it("shows six schedules and summarizes the seventh", () => {
    const range = monthGrid(new Date(2026, 6, 15));
    const onOpenSchedule = vi.fn();
    render(
      <MonthCalendar
        range={range}
        byDate={new Map([["2026-07-27", Array.from({ length: 7 }, (_, index) => schedule(index + 1))]])}
        selectedDate="2026-07-27"
        onSelectDate={vi.fn()}
        onOpenSchedule={onOpenSchedule}
        dragging={false}
        pointerOverDate=""
        dropPulseDate=""
        animated
      />
    );
    expect(screen.getByText("项目6")).toBeInTheDocument();
    expect(screen.queryByText("项目7")).not.toBeInTheDocument();
    expect(screen.getByText("+1")).toBeInTheDocument();
    screen.getByText("项目4").click();
    expect(onOpenSchedule).toHaveBeenCalledWith(expect.objectContaining({ id: "schedule-4" }));
  });
});
