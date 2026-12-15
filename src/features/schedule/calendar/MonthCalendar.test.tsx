import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { I18nProvider } from "../../../shared/i18n";
import { monthGrid } from "../../../shared/dates";
import { MonthCalendar } from "./MonthCalendar";
import type { ProjectSchedule } from "../domain";
import type { RoutineEvent } from "../../routine/agendaService";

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

afterEach(() => localStorage.removeItem("scheduleos.locale"));

describe("MonthCalendar drag feedback", () => {
  it("indexes the agenda once across drag updates and reindexes when events move or are cancelled", () => {
    const readStatus = vi.fn(() => "scheduled" as const);
    const first: RoutineEvent = {
      id: "a", title: "First", scheduledDate: "2026-07-27", startMinute: null, endMinute: null,
      get status() { return readStatus(); }, updatedAt: "v1"
    };
    const second: RoutineEvent = { ...first, id: "b", title: "Second" };
    readStatus.mockClear();
    const props = {
      range: monthGrid(new Date(2026, 6, 15)), byDate: new Map(), selectedDate: "2026-07-27",
      onSelectDate: vi.fn(), onOpenSchedule: vi.fn(), dragging: true, pointerOverDate: "",
      dropPulseDate: "", animated: false, routineEvents: [first, second]
    };
    const { container, rerender } = render(<MonthCalendar {...props} />);
    rerender(<MonthCalendar {...props} pointerOverDate="2026-07-28" />);
    expect(readStatus).toHaveBeenCalledTimes(1);
    const titles = (day: string) => Array.from(
      container.querySelectorAll(`[data-schedule-date="${day}"] .schedule-chip__name`),
      el => el.textContent
    );
    expect(titles("2026-07-27")).toEqual(["First", "Second"]);
    rerender(<MonthCalendar {...props} routineEvents={[
      { ...first, scheduledDate: "2026-07-28" }, { ...second, status: "cancelled" }
    ]} />);
    expect(titles("2026-07-27")).toEqual([]);
    expect(titles("2026-07-28")).toEqual(["First"]);
  });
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

  it("accepts temporary agenda drops on calendar dates", () => {
    const range = monthGrid(new Date(2026, 6, 15));
    const onAgendaDragOver = vi.fn();
    const onAgendaDrop = vi.fn();
    const { container } = render(<MonthCalendar range={range} byDate={new Map()} selectedDate="2026-07-27" onSelectDate={vi.fn()} onOpenSchedule={vi.fn()} dragging={false} pointerOverDate="" dropPulseDate="" animated={false} onAgendaDragOver={onAgendaDragOver} onAgendaDrop={onAgendaDrop} />);
    const target = container.querySelector<HTMLElement>('[data-schedule-date="2026-07-28"]')!;
    const transfer = { types: ["application/x-scheduleos-agenda"], dropEffect: "", getData: vi.fn() };
    fireEvent.dragOver(target, { dataTransfer: transfer });
    expect(onAgendaDragOver).toHaveBeenCalledWith("2026-07-28");
    const drop = new Event("drop", { bubbles: true, cancelable: true });
    Object.defineProperty(drop, "dataTransfer", { value: transfer });
    fireEvent(target, drop);
    expect(onAgendaDrop).toHaveBeenCalledWith(expect.objectContaining({ type: "drop" }), "2026-07-28");
  });

  it("makes scheduled temporary entries draggable to another calendar date", () => {
    const routineEvent: RoutineEvent = { id: "meeting", title: "FE meeting", scheduledDate: "2026-07-27", startMinute: 1200, endMinute: null, status: "scheduled", updatedAt: "v1" };
    const range = monthGrid(new Date(2026, 6, 15));
    const { container } = render(<MonthCalendar range={range} byDate={new Map()} selectedDate="2026-07-27" onSelectDate={vi.fn()} onOpenSchedule={vi.fn()} dragging={false} pointerOverDate="" dropPulseDate="" animated={false} routineEvents={[routineEvent]} />);
    const chip = screen.getByRole("button", { name: /FE meeting/ });
    expect(chip).toHaveAttribute("draggable", "true");
    const values: Record<string, string> = {};
    fireEvent.dragStart(chip, { dataTransfer: { setData: (type: string, value: string) => { values[type] = value; }, effectAllowed: "" } });
    expect(JSON.parse(values["application/x-scheduleos-agenda"])).toMatchObject({ id: "meeting", status: "scheduled" });
    expect(container.querySelector('[data-schedule-date="2026-07-27"]')).toBeInTheDocument();
  });

  it("shows a date-only half-hour event without inventing midnight", () => {
    const item: RoutineEvent = { id: "filming", title: "Synthetic filming", scheduledDate: "2026-07-27", startMinute: null, endMinute: null, durationMinutes: 30, status: "scheduled", updatedAt: "v1" };
    render(<MonthCalendar range={monthGrid(new Date(2026, 6, 15))} byDate={new Map()} selectedDate="2026-07-27" onSelectDate={vi.fn()} onOpenSchedule={vi.fn()} dragging={false} pointerOverDate="" dropPulseDate="" animated={false} routineEvents={[item]} />);
    const card = screen.getByRole("button", { name: /Synthetic filming/ });
    expect(card).toHaveTextContent("时间待定");
    expect(card).toHaveAttribute("title", "Synthetic filming · 时间待定 · 0.5 h");
    expect(card).not.toHaveTextContent("00:00");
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

  it("supports arrow-key date selection and announces the selected day", () => {
    const onSelectDate = vi.fn();
    render(<MonthCalendar range={monthGrid(new Date(2026, 6, 15))} byDate={new Map()} selectedDate="2026-07-27" onSelectDate={onSelectDate} onOpenSchedule={vi.fn()} dragging={false} pointerOverDate="" dropPulseDate="" animated={false} />);
    const selected = screen.getByRole("button", { pressed: true });
    fireEvent.keyDown(selected, { key: "ArrowRight" });
    expect(onSelectDate).toHaveBeenCalledWith("2026-07-28");
    expect(screen.getByRole("button", { name: /7月28日/ })).toHaveFocus();
  });
  it.each(["zh-CN", "en"])("renders localized weekdays and an actual leap day in %s", (locale) => {
    localStorage.setItem("scheduleos.locale",locale);
    const range=monthGrid(new Date(2032,1,1),locale);
    const { container }=render(<I18nProvider><MonthCalendar range={range} byDate={new Map()} selectedDate="2032-02-29" onSelectDate={vi.fn()} onOpenSchedule={vi.fn()} dragging={false} pointerOverDate="" dropPulseDate="" animated={false} /></I18nProvider>);
    const weekdays=Array.from(container.querySelectorAll(".calendar__weekdays span"), element => element.textContent);
    expect(weekdays).toEqual(locale === "en" ? ["Mon","Tue","Wed","Thu","Fri","Sat","Sun"] : ["周一","周二","周三","周四","周五","周六","周日"]);
    expect(screen.getByRole("button",{ pressed:true })).toHaveTextContent("29");
    expect(screen.getByRole("region")).toHaveAccessibleName(locale === "en" ? "Calendar for February 2032" : "2032年2月月历");
  });
  it("moves between weeks with keyboard without escaping the visible grid", () => {
    const range=monthGrid(new Date(2032,1,1)); const select=vi.fn();
    const { container }=render(<MonthCalendar range={range} byDate={new Map()} selectedDate="2032-02-29" onSelectDate={select} onOpenSchedule={vi.fn()} dragging={false} pointerOverDate="" dropPulseDate="" animated={false} />);
    const selected=screen.getByRole("button",{ pressed:true });
    fireEvent.keyDown(selected,{key:"ArrowUp"}); expect(select).toHaveBeenLastCalledWith("2032-02-22");
    expect(container.querySelector('[data-calendar-date="2032-02-22"]')).toHaveFocus();
    fireEvent.keyDown(selected,{key:"ArrowDown"}); expect(select).toHaveBeenLastCalledWith("2032-03-07");
    select.mockClear();
    fireEvent.keyDown(container.querySelector('[data-calendar-date="'+range.start+'"]')!,{key:"ArrowLeft"});
    expect(select).not.toHaveBeenCalled();
  });
});
