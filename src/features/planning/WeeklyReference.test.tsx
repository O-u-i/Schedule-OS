import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { WeeklyReference } from "./WeeklyReference";
import { buildReferenceWeek, DEFAULT_REFERENCE_TEMPLATE } from "./weeklyReferenceDomain";
import { weeklyReferenceService } from "./weeklyReferenceService";
import { agendaService, type RoutineEvent } from "../routine/agendaService";
import { I18nProvider } from "../../shared/i18n";
import { invoke } from "@tauri-apps/api/core";
import Database from "@tauri-apps/plugin-sql";
import type { FixedConstraint } from "./types";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(), isTauri: () => false }));
vi.mock("@tauri-apps/plugin-sql", () => ({ default: { load: vi.fn() } }));
vi.mock("../routine/agendaService", () => ({ agendaService: {
  listPending: vi.fn(), listRange: vi.fn(), getCheckin: vi.fn(), createPending: vi.fn(), createScheduled: vi.fn(),
  schedule: vi.fn(), updateScheduled: vi.fn(), cancel: vi.fn(), checkIn: vi.fn()
} }));

const course = (id: string, day = 1, start = 480, end = 600): FixedConstraint => ({ id, title: `课程 ${id}`, day_of_week: day, start_minute: start, end_minute: end, start_date: null, end_date: null, status: "active" });
function makeDataTransfer() {
  const values: Record<string, string> = {};
  return { get types() { return Object.keys(values); }, setData: (type: string, value: string) => { values[type] = value; }, getData: (type: string) => values[type] ?? "", effectAllowed: "", dropEffect: "" };
}
function dragEvent(type: string, dataTransfer: ReturnType<typeof makeDataTransfer>, clientY = 0) {
  const event = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperties(event, { dataTransfer: { value: dataTransfer }, clientY: { value: clientY } });
  return event;
}

describe("weekly reference, separate from check-ins", () => {
  beforeEach(() => {
    localStorage.clear(); vi.clearAllMocks();
    vi.mocked(agendaService.listPending).mockResolvedValue([]);
    vi.mocked(agendaService.listRange).mockResolvedValue([]);
    vi.mocked(agendaService.getCheckin).mockResolvedValue(null);
  });
  it("renders seven real weekdays from fixed periods and navigates weeks without writes", async () => {
    const setItem = vi.spyOn(Storage.prototype, "setItem");
    const snapshot = { constraints: [course("Monday"), course("Sunday", 7)] };
    const before = structuredClone(snapshot);
    render(<WeeklyReference snapshot={snapshot} today="2026-10-21" />);
    const grid = screen.getByRole("table", { name: "七天作息参考表" });
    expect(within(grid).getAllByRole("columnheader")).toHaveLength(8);
    expect(within(grid).getByText("课程 Monday")).toBeInTheDocument();
    expect(within(grid).getByText("课程 Sunday")).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "每周作息参考" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "每周作息参考" })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "下一周" }));
    expect(screen.getByText("2026-10-26 — 2026-11-01")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "本周" }));
    expect(snapshot).toEqual(before);
    expect(setItem).not.toHaveBeenCalled();
    setItem.mockRestore();
  });
  it("treats planned appointments with a known start and unknown end as occupied points", async () => {
    const show = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, "showModal");
    Object.defineProperty(HTMLDialogElement.prototype, "showModal", { configurable: true, value(this: HTMLDialogElement) { this.setAttribute("open", ""); } });
    const snapshot = {
      constraints: [],
      nodes: [{ id: "fe", project_id: "p", tree_id: "t", parent_id: null, title: "FE meeting", description: "", status: "not_started" as const, node_type: "action", planned_start: "2026-10-22", planned_end: "2026-10-22", deadline: null, estimate_minutes: null, appointment_start_minute: 1200, acceptance_criteria: "", scheduled_date: null, include_in_progress: 0 }]
    };
    try {
      render(<WeeklyReference snapshot={snapshot} today="2026-10-21" />);
      const appointment = screen.getByRole("button", { name: /FE meeting/ });
      expect(appointment).toHaveTextContent("20:00");
      expect(appointment).toHaveAttribute("aria-haspopup", "dialog");
      await userEvent.click(appointment);
      expect(within(screen.getByRole("dialog", { name: "详情" })).getByText("FE meeting")).toBeVisible();
    } finally {
      if (show) Object.defineProperty(HTMLDialogElement.prototype, "showModal", show);
      else Reflect.deleteProperty(HTMLDialogElement.prototype, "showModal");
    }
  });
  it("uses date ranges and status instead of repeating expired courses into every week", () => {
    const classes = [
      { ...course("ended"), end_date: "2026-10-18" },
      { ...course("starts-later", 3), start_date: "2026-10-22" },
      { ...course("inactive", 2), status: "inactive" as const },
      { ...course("valid", 4), start_date: "2026-10-22", end_date: "2026-10-22" },
      course("sunday", 7)
    ];
    const days = buildReferenceWeek(classes, "2026-10-21");
    expect(days.map(day => day.date)).toEqual(["2026-10-19", "2026-10-20", "2026-10-21", "2026-10-22", "2026-10-23", "2026-10-24", "2026-10-25"]);
    expect(days.flatMap(day => day.periods.filter(item => item.kind === "fixed").map(item => item.id))).toEqual(["valid", "sunday"]);
    expect(buildReferenceWeek(classes, "2026-12-31").map(day => day.date)).toEqual(["2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02", "2027-01-03"]);
  });
  it("opens complete short-period details with pointer and keyboard without writing plans or preferences", async () => {
    // jsdom does not implement native modal methods; the browser visual check covers them.
    const show = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, "showModal");
    const close = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, "close");
    Object.defineProperty(HTMLDialogElement.prototype, "showModal", { configurable: true, value(this: HTMLDialogElement) { this.setAttribute("open", ""); } });
    Object.defineProperty(HTMLDialogElement.prototype, "close", { configurable: true, value(this: HTMLDialogElement) { this.removeAttribute("open"); this.dispatchEvent(new Event("close")); } });
    const write = vi.spyOn(Storage.prototype, "setItem");
    try {
    const title = "完整保留的很长课程标题：十五月短时段与窄列重叠也可以读取完整内容";
    const snapshot = { constraints: [{ ...course("short", 1, 540, 555), title }, course("overlap", 1, 540, 555)] };
    const before = structuredClone(snapshot);
    const user = userEvent.setup();
    const { unmount } = render(<WeeklyReference snapshot={snapshot} today="2026-10-21" />);
    const block = screen.getByRole("button", { name: new RegExp(title) });
    expect(block).toHaveAttribute("aria-haspopup", "dialog");
    expect(block.querySelector("time")).toHaveTextContent("09:00–09:15");
    await user.click(block);
    let detail = screen.getByRole("dialog", { name: "详情" });
    expect(within(detail).getByText(title)).toBeVisible();
    expect(within(detail).getByText("2026-10-19")).toBeVisible();
    expect(within(detail).getByText("09:00–09:15")).toBeVisible();
    expect(within(detail).getByText("已登记课表 / 固定时段")).toBeVisible();
    await user.click(within(detail).getByRole("button", { name: "关闭" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    block.focus();
    await user.keyboard("{Enter}");
    detail = screen.getByRole("dialog", { name: "详情" });
    expect(within(detail).getByText(title)).toBeVisible();
    expect(snapshot).toEqual(before);
    expect(write).not.toHaveBeenCalled();
    expect(invoke).not.toHaveBeenCalled();
    expect(Database.load).not.toHaveBeenCalled();
    unmount();
    localStorage.setItem("scheduleos.locale", "en");
    write.mockClear();
    render(<I18nProvider><WeeklyReference snapshot={{ constraints: [] }} today="2026-10-21" /></I18nProvider>);
    await user.click(screen.getAllByRole("button", { name: /Walk & stretch/ })[0]);
    detail = screen.getByRole("dialog", { name: "Details" });
    expect(within(detail).getByText("Adjustable routine examples")).toBeVisible();
    expect(detail.textContent).not.toMatch(/[\u3400-\u9fff]/);
    expect(write).not.toHaveBeenCalled();
    } finally {
      if (show) Object.defineProperty(HTMLDialogElement.prototype, "showModal", show); else Reflect.deleteProperty(HTMLDialogElement.prototype, "showModal");
      if (close) Object.defineProperty(HTMLDialogElement.prototype, "close", close); else Reflect.deleteProperty(HTMLDialogElement.prototype, "close");
      write.mockRestore();
    }
  });
  it("keeps overlapping fixed periods intact, moves suggestions around them and adjusts the previous evening", () => {
    const constraints = [course("early"), course("overlap", 1, 540, 660), course("lunch-class", 1, 720, 840), course("late-class", 2, 1140, 1260)];
    const original = structuredClone(constraints);
    const days = buildReferenceWeek(constraints, "2026-10-21");
    expect(days[0].earlyStart).toBe(true);
    expect(days[0].overlaps).toBe(true);
    const fixed = days[0].periods.filter(item => item.kind === "fixed");
    expect(fixed.find(item => item.id === "early")).toMatchObject({ start: 480, end: 600, lanes: 2 });
    expect(fixed.find(item => item.id === "overlap")).toMatchObject({ start: 540, end: 660, lane: 1 });
    expect(days[0].periods.find(item => item.id === "morning")).toMatchObject({ start: 420, end: 435 });
    expect(days[6].periods.find(item => item.id === "rest")).toMatchObject({ start: 1320, end: 1440 });
    for (const day of days) for (const suggestion of day.periods.filter(item => item.kind === "suggestion")) {
      expect(day.periods.filter(item => item.kind === "fixed").every(item => suggestion.end <= item.start || suggestion.start >= item.end)).toBe(true);
    }
    expect(constraints).toEqual(original);
  });
  it("does not call an unregistered day free time or force suggestions into a full fixed day", () => {
    const days = buildReferenceWeek([course("all-day", 1, 0, 1440)], "2026-10-21");
    expect(days[0].periods.filter(item => item.kind === "fixed")).toHaveLength(1);
    expect(days[0].periods.filter(item => item.kind === "fixed")[0]).toMatchObject({ start: 0, end: 1440 });
    expect(days[0].overlaps).toBe(true);
    expect(days[0].periods.some(item => item.kind === "suggestion")).toBe(false);
    expect(days[0].unavailable).toContain("午餐");
    expect(days[4].periods.some(item => item.kind === "fixed")).toBe(false);
    expect(days[4].periods.some(item => item.kind === "sleep")).toBe(true);
    render(<WeeklyReference snapshot={{ constraints: [] }} today="2026-10-21" />);
    expect(screen.getByText(/空白不代表可用容量/)).toBeInTheDocument();
    expect(screen.queryAllByRole("checkbox")).toHaveLength(0);
  });
  it("persists only the explicitly saved reference template and reuses it on another week", async () => {
    const user = userEvent.setup();
    const { unmount } = render(<WeeklyReference snapshot={{ constraints: [] }} today="2026-10-21" />);
    await user.click(screen.getByRole("button", { name: "调整参考模板" }));
    const wake = screen.getByLabelText("起床参考时间");
    await user.clear(wake); await user.type(wake, "08:30");
    await user.click(screen.getByRole("button", { name: "保存参考模板" }));
    expect(screen.getByRole("status")).toHaveTextContent("参考模板已保存到本机；运动时间仍只是可调整参考。未创建计划或打卡。");
    expect(weeklyReferenceService.read().template.wake).toBe(510);
    expect(Object.keys(localStorage)).toEqual(["scheduleos.weekly-reference.v1"]);
    unmount();
    render(<WeeklyReference snapshot={{ constraints: [] }} today="2026-11-01" />);
    expect(screen.getAllByText((_, element) => element?.tagName === "TIME" && element.textContent === "08:30–08:45")).toHaveLength(7);
  });
  it("keeps malformed stored data untouched and reports an explicit-save failure", async () => {
    localStorage.setItem("scheduleos.weekly-reference.v1", "bad-original");
    const user = userEvent.setup();
    render(<WeeklyReference snapshot={{ constraints: [] }} today="2026-10-21" />);
    expect(screen.getByRole("status")).toHaveTextContent("原内容未被覆盖");
    expect(localStorage.getItem("scheduleos.weekly-reference.v1")).toBe("bad-original");
    await user.click(screen.getByRole("button", { name: "调整参考模板" }));
    const write = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("blocked"); });
    await user.click(screen.getByRole("button", { name: "保存参考模板" }));
    expect(screen.getByRole("alert")).toHaveTextContent("参考模板未能保存");
    write.mockRestore();
    expect(localStorage.getItem("scheduleos.weekly-reference.v1")).toBe("bad-original");
  });
  it("rejects invalid times rather than silently normalizing them", () => {
    expect(() => weeklyReferenceService.save({ ...DEFAULT_REFERENCE_TEMPLATE, wake: NaN })).toThrow("请填写有效的参考时间。");
    expect(() => weeklyReferenceService.save({ ...DEFAULT_REFERENCE_TEMPLATE, bedtime: 180 })).toThrow("请填写有效的参考时间。");
    expect(() => weeklyReferenceService.save({ ...DEFAULT_REFERENCE_TEMPLATE, quizDay: "7" as unknown as number })).toThrow("请填写有效的参考时间。");
    expect(() => weeklyReferenceService.save({ ...DEFAULT_REFERENCE_TEMPLATE, weekdayMeals: { 1: { breakfast: 480 } as { lunch?: number } } })).toThrow("请填写有效的参考时间。");
    expect(() => weeklyReferenceService.save({ ...DEFAULT_REFERENCE_TEMPLATE, sleepLatencyMinutes: 181 })).toThrow("请填写有效的参考时间。");
    expect(() => weeklyReferenceService.save({ ...DEFAULT_REFERENCE_TEMPLATE, runningMinutes: 181 })).toThrow("请填写有效的参考时间。");
    expect(() => weeklyReferenceService.save({ ...DEFAULT_REFERENCE_TEMPLATE, preparationMinutes: 181 })).toThrow("请填写有效的参考时间。");
    expect(localStorage.length).toBe(0);
  });
  it("adds new optional fields to an older local template without losing saved preferences", () => {
    localStorage.setItem("scheduleos.weekly-reference.v1", JSON.stringify({ wake: 510, bedtime: 1350, lunch: 750, dinner: 1080, walk: 990 }));
    const saved = weeklyReferenceService.read();
    expect(saved.warning).toBe("");
    expect(saved.template.wake).toBe(510);
    expect(saved.template.englishStart).toBe(1140);
    expect(saved.template.sleepMinutes).toBe(540);
    expect(saved.template.runningDays).toEqual(DEFAULT_REFERENCE_TEMPLATE.runningDays);
    expect(saved.template.fitnessDays).toEqual(DEFAULT_REFERENCE_TEMPLATE.fitnessDays);
    expect(saved.template.ballDays).toEqual([]);
    expect(localStorage.getItem("scheduleos.weekly-reference.v1")).not.toContain("englishStart");
  });
  it("requires weekly running and fitness references while keeping ball sport optional", () => {
    expect(() => weeklyReferenceService.save({ ...DEFAULT_REFERENCE_TEMPLATE, runningDays: [] })).toThrow("请填写有效的参考时间。");
    expect(() => weeklyReferenceService.save({ ...DEFAULT_REFERENCE_TEMPLATE, fitnessDays: [] })).toThrow("请填写有效的参考时间。");
    weeklyReferenceService.save({ ...DEFAULT_REFERENCE_TEMPLATE, ballDays: [] });
    expect(weeklyReferenceService.read().template.ballDays).toEqual([]);
  });
  it("persists a moved routine period as a date-specific template override", () => {
    weeklyReferenceService.movePeriod("2026-10-24", "2026-10-20", "running", 480);
    expect(weeklyReferenceService.read().template.periodOverrides).toEqual({ "2026-10-24:running": -1, "2026-10-20:running": 480 });
    expect(buildReferenceWeek([], "2026-10-21", weeklyReferenceService.read().template)[1].periods.find(item => item.id === "running")?.start).toBe(480);
  });
  it("rejects a routine template drop onto fixed time without changing the saved template", () => {
    expect(() => weeklyReferenceService.movePeriod("2026-10-24", "2026-10-20", "running", 540, [course("fixed", 2, 480, 600)])).toThrow("该半小时时段被固定安排或睡眠占用，请选择其他时段。");
    expect(weeklyReferenceService.read().template.periodOverrides).toEqual({});
  });
  it("drops a pending item into the matching weekday and half-hour slot through the agenda service", async () => {
    const pending: RoutineEvent = { id: "temp", title: "FE paper", scheduledDate: null, startMinute: null, endMinute: null, status: "pending", updatedAt: "v1" };
    vi.mocked(agendaService.listPending).mockResolvedValue([pending]);
    Object.defineProperty(window, "__TAURI_INTERNALS__", { configurable: true, value: {} });
    const { container } = render(<WeeklyReference snapshot={{ constraints: [] }} today="2026-10-21" />);
    try {
      const item = await screen.findByRole("button", { name: /FE paper/ });
      const transfer = makeDataTransfer();
      fireEvent(item, dragEvent("dragstart", transfer));
      const target = container.querySelector<HTMLElement>('[data-reference-date="2026-10-22"]')!;
      vi.spyOn(target, "getBoundingClientRect").mockReturnValue({ x: 0, y: 100, top: 100, left: 0, right: 200, bottom: 1252, width: 200, height: 1152, toJSON: () => ({}) });
      fireEvent(target, dragEvent("drop", transfer, 124));
      await waitFor(() => expect(agendaService.schedule).toHaveBeenCalledWith("temp", { date: "2026-10-22", startMinute: 450, endMinute: null, expectedUpdatedAt: "v1" }));
      expect(agendaService.updateScheduled).not.toHaveBeenCalled();
      expect(container.querySelectorAll('[data-reference-date="2026-10-22"] [draggable="true"]')).toBeTruthy();
    } finally { Reflect.deleteProperty(window, "__TAURI_INTERNALS__"); }
  });
  it("moves a scheduled one-time item by updating the same linked record and preserving its duration", async () => {
    const meeting: RoutineEvent = { id: "meeting", title: "FE meeting", scheduledDate: "2026-10-22", startMinute: 780, endMinute: 840, status: "scheduled", updatedAt: "v2" };
    vi.mocked(agendaService.listRange).mockResolvedValue([meeting]);
    Object.defineProperty(window, "__TAURI_INTERNALS__", { configurable: true, value: {} });
    const { container } = render(<WeeklyReference snapshot={{ constraints: [] }} today="2026-10-21" />);
    try {
      const item = await screen.findByRole("button", { name: /FE meeting/ });
      expect(item).toHaveAttribute("draggable", "true");
      const transfer = makeDataTransfer();
      fireEvent(item, dragEvent("dragstart", transfer));
      const target = container.querySelector<HTMLElement>('[data-reference-date="2026-10-22"]')!;
      vi.spyOn(target, "getBoundingClientRect").mockReturnValue({ x: 0, y: 100, top: 100, left: 0, right: 200, bottom: 1252, width: 200, height: 1152, toJSON: () => ({}) });
      fireEvent(target, dragEvent("drop", transfer, 124));
      await waitFor(() => expect(agendaService.updateScheduled).toHaveBeenCalledWith("meeting", {
        date: "2026-10-22", startMinute: 450, endMinute: 510, title: "FE meeting", expectedUpdatedAt: "v2"
      }));
      expect(agendaService.schedule).not.toHaveBeenCalled();
      expect(agendaService.createPending).not.toHaveBeenCalled();
    } finally { Reflect.deleteProperty(window, "__TAURI_INTERNALS__"); }
  });
  it("keeps the same reference cards when an unknown-end temporary item is moved", async () => {
    const item: RoutineEvent = { id: "research", title: "Research exam options", scheduledDate: "2026-10-25", startMinute: 540, endMinute: null, status: "scheduled", updatedAt: "v1" };
    vi.mocked(agendaService.listRange).mockResolvedValue([item]);
    Object.defineProperty(window, "__TAURI_INTERNALS__", { configurable: true, value: {} });
    const { container } = render(<WeeklyReference snapshot={{ constraints: [] }} today="2026-10-25" />);
    try {
      const event = await screen.findByRole("button", { name: /Research exam options/ });
      const sunday = container.querySelector<HTMLElement>('[data-reference-date="2026-10-25"]')!;
      expect(within(sunday).getByRole("button", { name: /周末小考/ })).toBeInTheDocument();
      const before = Array.from(sunday.querySelectorAll<HTMLElement>(".is-suggestion,.is-exercise"), element => [element.textContent, element.style.top]);
      vi.mocked(agendaService.listRange).mockResolvedValue([{ ...item, startMinute: 780, updatedAt: "v2" }]);
      const transfer = makeDataTransfer();
      fireEvent(event, dragEvent("dragstart", transfer));
      fireEvent(sunday, dragEvent("drop", transfer, 288));
      window.dispatchEvent(new CustomEvent("personal-schedule-data-changed", { detail: { entity: "schedule" } }));
      await waitFor(() => expect(screen.getByRole("button", { name: /Research exam options/ })).toHaveTextContent("13:00"));
      expect(Array.from(sunday.querySelectorAll<HTMLElement>(".is-suggestion,.is-exercise"), element => [element.textContent, element.style.top])).toEqual(before);
    } finally { Reflect.deleteProperty(window, "__TAURI_INTERNALS__"); }
  });
  it("shows a dated temporary event without a fake clock position and opens half-hour editing", async () => {
    const show = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, "showModal");
    Object.defineProperty(HTMLDialogElement.prototype, "showModal", { configurable: true, value(this: HTMLDialogElement) { this.setAttribute("open", ""); } });
    const item: RoutineEvent = { id: "video", title: "Record video", scheduledDate: "2026-10-27", startMinute: null, endMinute: null, durationMinutes: 30, status: "scheduled", updatedAt: "v1" };
    vi.mocked(agendaService.listRange).mockResolvedValue([item]);
    Object.defineProperty(window, "__TAURI_INTERNALS__", { configurable: true, value: {} });
    const { container } = render(<WeeklyReference snapshot={{ constraints: [] }} today="2026-10-27" />);
    try {
      const card = await screen.findByRole("button", { name: /Record video/ });
      expect(card).toHaveTextContent("时间待定");
      expect(card).toHaveTextContent("0.5 h");
      expect(container.querySelector('[data-reference-date="2026-10-27"]')).not.toContainElement(card);
      await userEvent.dblClick(card);
      const editor = screen.getByRole("dialog", { name: "临时日程编辑" });
      expect(within(editor).getByLabelText("开始时间（可稍后设置）")).toHaveValue("");
      expect(within(editor).getByLabelText("时长（小时）")).toHaveValue(0.5);
    } finally {
      Reflect.deleteProperty(window, "__TAURI_INTERNALS__");
      if (show) Object.defineProperty(HTMLDialogElement.prototype, "showModal", show); else Reflect.deleteProperty(HTMLDialogElement.prototype, "showModal");
    }
  });
  it("opens a calendar-linked event on the weekly board and keeps cancellation available without a duplicate list", async () => {
    const previousHash = window.location.hash;
    const show = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, "showModal");
    const close = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, "close");
    Object.defineProperty(HTMLDialogElement.prototype, "showModal", { configurable: true, value(this: HTMLDialogElement) { this.setAttribute("open", ""); } });
    Object.defineProperty(HTMLDialogElement.prototype, "close", { configurable: true, value(this: HTMLDialogElement) { this.removeAttribute("open"); this.dispatchEvent(new Event("close")); } });
    const meeting: RoutineEvent = { id: "meeting", title: "FE meeting", scheduledDate: "2026-10-22", startMinute: 780, endMinute: 840, status: "scheduled", updatedAt: "v2" };
    vi.mocked(agendaService.listRange).mockResolvedValue([meeting]);
    vi.mocked(agendaService.cancel).mockResolvedValue(undefined);
    Object.defineProperty(window, "__TAURI_INTERNALS__", { configurable: true, value: {} });
    window.location.hash = "#/weekly?date=2026-10-22&event=meeting";
    try {
      const user = userEvent.setup();
      render(<WeeklyReference snapshot={{ constraints: [] }} today="2026-10-21" />);
      const detail = await screen.findByRole("dialog", { name: "详情" });
      expect(within(detail).getByText("FE meeting")).toBeVisible();
      expect(screen.queryByRole("region", { name: "对应日期的临时日程" })).not.toBeInTheDocument();
      expect(within(detail).getByRole("button", { name: "调整时间与时长" })).toBeEnabled();
      await user.click(within(detail).getByRole("button", { name: "取消临时日程" }));
      await waitFor(() => expect(agendaService.cancel).toHaveBeenCalledWith("meeting", "v2"));
    } finally {
      window.location.hash = previousHash;
      Reflect.deleteProperty(window, "__TAURI_INTERNALS__");
      if (show) Object.defineProperty(HTMLDialogElement.prototype, "showModal", show); else Reflect.deleteProperty(HTMLDialogElement.prototype, "showModal");
      if (close) Object.defineProperty(HTMLDialogElement.prototype, "close", close); else Reflect.deleteProperty(HTMLDialogElement.prototype, "close");
    }
  });
  it("moves a routine template block through the date override while fixed classes stay locked", async () => {
    const { container } = render(<WeeklyReference snapshot={{ constraints: [course("class", 2, 480, 600)] }} today="2026-10-21" />);
    const source = container.querySelector<HTMLElement>('[data-reference-date="2026-10-24"]')!;
    const target = container.querySelector<HTMLElement>('[data-reference-date="2026-10-20"]')!;
    const run = source.querySelector<HTMLButtonElement>('[title*="晨跑"]')!;
    expect(run).toHaveAttribute("draggable", "true");
    expect(target.querySelector('[title*="课程 class"]')).toHaveAttribute("draggable", "false");
    const transfer = makeDataTransfer();
    fireEvent(run, dragEvent("dragstart", transfer));
    vi.spyOn(target, "getBoundingClientRect").mockReturnValue({ x: 0, y: 100, top: 100, left: 0, right: 200, bottom: 1252, width: 200, height: 1152, toJSON: () => ({}) });
    fireEvent(target, dragEvent("drop", transfer, 244));
    await waitFor(() => expect(weeklyReferenceService.read().template.periodOverrides).toEqual({ "2026-10-24:running": -1, "2026-10-20:running": 600 }));
    expect(screen.getByText("参考模板时段已调整；固定课表和临时事项未修改。")).toBeInTheDocument();
  });
  it("uses localized weekday names and preserves user-authored course names", () => {
    localStorage.setItem("scheduleos.locale", "en");
    render(<I18nProvider><WeeklyReference snapshot={{ constraints: [{ ...course("raw"), title: "课程原文" }] }} today="2026-10-21" /></I18nProvider>);
    expect(screen.getByText("Mon")).toBeInTheDocument();
    expect(screen.getByText("Sun")).toBeInTheDocument();
    expect(screen.getByText("课程原文")).toBeInTheDocument();
  });
  it("updates rendered courses when navigating across their start and end dates", async () => {
    const user = userEvent.setup();
    render(<WeeklyReference snapshot={{ constraints: [
      { ...course("ending"), end_date: "2026-10-19" },
      { ...course("starting"), start_date: "2026-10-26" },
      { ...course("one-day", 7), start_date: "2026-11-01", end_date: "2026-11-01" }
    ] }} today="2026-10-21" />);
    expect(screen.getByText("课程 ending")).toBeInTheDocument();
    expect(screen.queryByText("课程 starting")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "下一周" }));
    expect(screen.queryByText("课程 ending")).not.toBeInTheDocument();
    expect(screen.getByText("课程 starting")).toBeInTheDocument();
    expect(screen.getByText("课程 one-day")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "下一周" }));
    expect(screen.queryByText("课程 one-day")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "本周" }));
    expect(screen.getByText("课程 ending")).toBeInTheDocument();
    expect(invoke).not.toHaveBeenCalled();
    expect(Database.load).not.toHaveBeenCalled();
  });
  it("keeps all English UI and diagnostics pure while preserving authored data and making no database or native requests", async () => {
    localStorage.setItem("scheduleos.locale", "en");
    localStorage.setItem("scheduleos.weekly-reference.v1", "bad-original");
    const snapshot = { constraints: [
      { ...course("overlap-a"), title: "课程原文" },
      { ...course("overlap-b", 1, 540, 660), title: "课程原文" },
      { ...course("full-day", 2, 0, 1440), title: "课程原文" }
    ] };
    const before = structuredClone(snapshot);
    const { container } = render(<I18nProvider><WeeklyReference snapshot={snapshot} today="2026-10-21" /></I18nProvider>);
    const assertPure = () => {
      expect(container.textContent?.replaceAll("课程原文", "")).not.toMatch(/[\u3400-\u9fff]/);
      for (const element of container.querySelectorAll("[aria-label],[title],[placeholder]")) for (const attribute of ["aria-label", "title", "placeholder"]) {
        expect(element.getAttribute(attribute)?.replaceAll("课程原文", "") ?? "").not.toMatch(/[\u3400-\u9fff]/);
      }
    };
    assertPure();
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Adjust reference template" }));
    assertPure();
    const write = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("blocked"); });
    await user.click(screen.getByRole("button", { name: "Save reference template" }));
    expect(screen.getByRole("alert")).toHaveTextContent("The reference template could not be saved");
    assertPure(); write.mockRestore();
    await user.click(screen.getByRole("button", { name: "Save reference template" }));
    expect(screen.getByRole("status")).toHaveTextContent("No check-in tasks were created");
    await user.click(screen.getByRole("button", { name: "Next week" }));
    assertPure();
    expect(snapshot).toEqual(before);
    expect(Object.keys(localStorage).sort()).toEqual(["scheduleos.locale", "scheduleos.weekly-reference.v1"]);
    expect(invoke).not.toHaveBeenCalled();
    expect(Database.load).not.toHaveBeenCalled();
  });
});
