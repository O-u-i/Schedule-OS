import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { I18nProvider, useI18n } from "../../../shared/i18n";
import { CalendarToolbar } from "./CalendarToolbar";
import { MonthCalendar } from "./MonthCalendar";
import { useScheduleWorkspace } from "../useScheduleWorkspace";

const workspaceMocks = vi.hoisted(() => ({ listRange: vi.fn(async () => []) }));
vi.mock("../scheduleService", () => ({ scheduleService: workspaceMocks }));
vi.mock("../../../infrastructure/events/dataChangeBus", () => ({ subscribeDataChanged: async () => () => undefined }));
afterEach(() => localStorage.removeItem("scheduleos.locale"));
const props = () => ({ anchor: new Date(2026, 9, 1), minYear: 1900, maxYear: 9998, canPrevious: true, canNext: true, onSelectMonth: vi.fn().mockReturnValue(true), onPrevious: vi.fn(), onNext: vi.fn(), onToday: vi.fn() });
async function chooseMonth(user: ReturnType<typeof userEvent.setup>, value: number) {
  await user.click(screen.getByRole("combobox", { name: /月份|Month/ }));
  await user.click(screen.getAllByRole("option")[value - 1]);
}
const monthLabel = (month: number, locale = "zh-CN") => new Intl.DateTimeFormat(locale, { month: "long" }).format(new Date(2026, month - 1, 1));
describe("direct calendar controls", () => {
  it("reuses localized month labels when only the parent drag state changes", () => {
    const actions = props();
    const { rerender } = render(<CalendarToolbar {...actions} />);
    const formats = vi.spyOn(Intl, "DateTimeFormat");
    try {
      rerender(<CalendarToolbar {...actions} onPrevious={vi.fn()} />);
      expect(formats).not.toHaveBeenCalled();
    } finally {
      formats.mockRestore();
    }
    expect(screen.getByRole("combobox", { name: "月份" })).toHaveTextContent(monthLabel(10));
  });
  it("accepts a keyboard year then a month without repeated navigation", async () => {
    const actions = props(); render(<CalendarToolbar {...actions} />);
    const user = userEvent.setup();
    const year = screen.getByRole("spinbutton", { name: "年份" });
    await user.clear(year); await user.type(year, "2031{Enter}");
    await chooseMonth(user, 2);
    expect(actions.onSelectMonth).toHaveBeenLastCalledWith(2031, 2);
  });
  it("keeps invalid year text visible rather than navigating to 1999", async () => {
    const actions = props(); render(<CalendarToolbar {...actions} />);
    const user = userEvent.setup(); const year = screen.getByRole("spinbutton", { name: "年份" });
    await user.clear(year); await user.type(year, "99{Enter}");
    expect(actions.onSelectMonth).not.toHaveBeenCalled();
    expect(screen.getByRole("alert")).toHaveTextContent("1900");
    expect(year).toHaveValue(99);
  });
  it("changes month labels with language without discarding a typed year", async () => {
    localStorage.setItem("scheduleos.locale", "zh-CN");
    function Switch() { const { setLocale } = useI18n(); return <button onClick={() => setLocale("en")}>Switch</button>; }
    render(<I18nProvider><Switch /><CalendarToolbar {...props()} /></I18nProvider>);
    const user = userEvent.setup(); const year = screen.getByRole("spinbutton", { name: "年份" });
    await user.clear(year); await user.type(year, "2031");
    await user.click(screen.getByRole("button", { name: "Switch" }));
    expect(screen.getByRole("spinbutton", { name: "Year" })).toHaveValue(2031);
    await user.click(screen.getByRole("combobox", { name: "Month" }));
    expect(screen.getByRole("option", { name: "February" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Previous month" })).toBeInTheDocument();
    expect(screen.getByRole("heading")).toHaveTextContent("October 2026");
    expect(screen.getByRole("button", { name: "Go" })).toBeInTheDocument();
  });
  it("offers an explicit jump action without navigating during editing", async () => {
    const actions = props(); render(<CalendarToolbar {...actions} />);
    const user = userEvent.setup(); const year = screen.getByRole("spinbutton", { name: "年份" });
    await user.clear(year); await user.type(year, "2031"); await user.tab();
    expect(actions.onSelectMonth).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "前往" }));
    expect(actions.onSelectMonth).toHaveBeenLastCalledWith(2031, 10);
  });
  it("cancels incomplete input with Escape and resets it when returning to today", async () => {
    const actions = props(); render(<CalendarToolbar {...actions} />);
    const user = userEvent.setup(); const year = screen.getByRole("spinbutton", { name: "年份" });
    await user.clear(year); await user.type(year, "99{Enter}");
    expect(screen.getByRole("alert")).toBeInTheDocument();
    await user.keyboard("{Escape}");
    expect(year).toHaveValue(2026); expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    await user.clear(year); await user.type(year, "99{Enter}");
    await user.click(screen.getByRole("button", { name: "今天" }));
    expect(actions.onToday).toHaveBeenCalledOnce();
    expect(year).toHaveValue(new Date().getFullYear()); expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
  it("resets uncommitted year input on navigation within the same year", async () => {
    const actions = props(); const { rerender } = render(<CalendarToolbar {...actions} />);
    const user = userEvent.setup(); const year = screen.getByRole("spinbutton", { name: "年份" });
    await user.clear(year); await user.type(year, "2031");
    rerender(<CalendarToolbar {...actions} anchor={new Date(2026, 10, 1)} />);
    expect(year).toHaveValue(2026);
    expect(screen.getByRole("heading")).toHaveTextContent("2026年11月");
  });
  it("preserves the displayed month after a rejected selection and respects disabled arrows", async () => {
    const actions = props(); actions.onSelectMonth.mockReturnValue(false);
    render(<CalendarToolbar {...actions} canPrevious={false} canNext={false} />);
    const user = userEvent.setup();
    await chooseMonth(user, 2);
    expect(screen.getByRole("alert")).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "月份" })).toHaveTextContent(monthLabel(10));
    await user.click(screen.getByRole("button", { name: "上个月" }));
    await user.click(screen.getByRole("button", { name: "下个月" }));
    expect(actions.onPrevious).not.toHaveBeenCalled(); expect(actions.onNext).not.toHaveBeenCalled();
  });
});

function CalendarWorkspace() {
  const workspace = useScheduleWorkspace();
  const { setLocale, locale } = useI18n();
  return <>
    <button onClick={() => setLocale(locale === "en" ? "zh-CN" : "en")}>Switch</button>
    <CalendarToolbar {...workspace} onSelectMonth={workspace.selectMonth} onPrevious={workspace.previousMonth} onNext={workspace.nextMonth} onToday={workspace.currentMonth} />
    <MonthCalendar range={workspace.range} byDate={workspace.byDate} selectedDate={workspace.selectedDate} onSelectDate={workspace.setSelectedDate} onOpenSchedule={vi.fn()} dragging={false} pointerOverDate="" dropPulseDate="" animated={false} />
  </>;
}

describe("direct calendar controls with the real calendar workspace", () => {
  it("opens a requested date even when the calendar view is already mounted", async () => {
    render(<I18nProvider><CalendarWorkspace /></I18nProvider>);
    const previous = window.location.hash;
    try {
      await act(async () => {
        window.location.hash = "#/calendar?date=2031-02-10";
        window.dispatchEvent(new HashChangeEvent("hashchange"));
      });
      expect(screen.getByRole("heading")).toHaveTextContent("2031年2月");
      expect(screen.getByRole("button", { pressed: true })).toHaveTextContent("10");
    } finally {
      window.location.hash = previous;
    }
  });

  it("jumps to a leap year, clamps February and changes the whole calendar language", async () => {
    render(<I18nProvider><CalendarWorkspace /></I18nProvider>);
    const user = userEvent.setup();
    const year = screen.getByRole("spinbutton", { name: "年份" });
    await user.clear(year); await user.type(year, "2032");
    await chooseMonth(user, 2);
    expect(screen.getByRole("heading")).toHaveTextContent("2032年2月");
    await user.click(screen.getByRole("button", { name: "选择 2032年2月29日星期日" }));
    expect(screen.getByRole("button", { pressed: true })).toHaveTextContent("29");
    await user.clear(year); await user.type(year, "2031{Enter}");
    expect(screen.getByRole("heading")).toHaveTextContent("2031年2月");
    expect(screen.getByRole("button", { pressed: true })).toHaveTextContent("28");
    await user.click(screen.getByRole("button", { name: "Switch" }));
    expect(screen.getByRole("region")).toHaveAccessibleName("Calendar for February 2031");
    expect(screen.getByRole("button", { pressed: true })).toHaveAccessibleName("Select Friday, February 28, 2031");
    expect(screen.getByRole("spinbutton", { name: "Year" })).toHaveValue(2031);
    await user.click(screen.getByRole("combobox", { name: "Month" }));
    expect(screen.getByRole("option", { name: "February" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("button", { name: "Previous month" })).toBeInTheDocument();
  });

  it("supports year bounds and December/January without repeated month clicks", async () => {
    render(<I18nProvider><CalendarWorkspace /></I18nProvider>);
    const user = userEvent.setup();
    const year = screen.getByRole("spinbutton", { name: "年份" });
    await user.clear(year); await user.type(year, "1900"); await chooseMonth(user, 1);
    expect(screen.getByRole("heading")).toHaveTextContent("1900年1月");
    expect(screen.getByRole("button", { name: "上个月" })).toBeDisabled();
    await user.clear(year); await user.type(year, "2031"); await chooseMonth(user, 12);
    const month = screen.getByRole("combobox", { name: "月份" });
    await user.click(screen.getByRole("button", { name: "下个月" }));
    expect(year).toHaveValue(2032); expect(month).toHaveTextContent(monthLabel(1));
    await user.click(screen.getByRole("button", { name: "上个月" }));
    expect(year).toHaveValue(2031); expect(month).toHaveTextContent(monthLabel(12));
    await user.clear(year); await user.type(year, "9998{Enter}");
    expect(screen.getByRole("heading")).toHaveTextContent("9998年12月");
    expect(screen.getByRole("button", { name: "下个月" })).toBeDisabled();
    await user.clear(year); await user.type(year, "9999{Enter}");
    expect(screen.getByRole("alert")).toHaveTextContent("1900–9998");
    expect(screen.getByRole("heading")).toHaveTextContent("9998年12月");
    await user.keyboard("{Escape}");
    expect(year).toHaveValue(9998); expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});
