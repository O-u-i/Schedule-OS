import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { monthGrid } from "../../../shared/dates";
import { MonthCalendar } from "./MonthCalendar";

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
});
