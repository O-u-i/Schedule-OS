import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { WeeklyReference } from "./WeeklyReference";
import { buildReferenceWeek } from "./weeklyReferenceDomain";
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
const LEGACY_KEY = "scheduleos.weekly-reference.v1";
const BLOCKS_KEY = "scheduleos.weekly-reference.v2";
const syntheticBlock = { id: "synthetic-block", title: "Synthetic routine", days: [1], start: 540, end: 600, parked: false };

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
    localStorage.setItem(LEGACY_KEY, JSON.stringify({ wake: 510 }));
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
  it("keeps overlapping fixed periods and custom times intact and shows the conflict", () => {
    const constraints = [course("early"), course("overlap", 1, 540, 660)];
    const original = structuredClone(constraints);
    localStorage.setItem(BLOCKS_KEY, JSON.stringify([syntheticBlock]));
    render(<WeeklyReference snapshot={{ constraints }} today="2026-10-21" />);
    const monday = within(screen.getByRole("cell", { name: "2026-10-19" }));
    expect(monday.getByRole("button", { name: /课程 early/ })).toHaveTextContent("08:00–10:00");
    expect(monday.getByRole("button", { name: /课程 overlap/ })).toHaveTextContent("09:00–11:00");
    expect(monday.getByRole("button", { name: /Synthetic routine/ })).toHaveTextContent("09:00–10:00");
    expect(screen.getByText(/有时间冲突/)).toBeVisible();
    expect(constraints).toEqual(original);
  });
  it("shows fixed periods on their calendar date and does not treat blank space as free capacity", () => {
    render(<WeeklyReference snapshot={{ constraints: [course("all-day", 1, 0, 1440)] }} today="2026-10-21" />);
    expect(within(screen.getByRole("cell", { name: "2026-10-19" })).getByRole("button", { name: /课程 all-day/ })).toHaveTextContent("00:00–24:00");
    expect(within(screen.getByRole("cell", { name: "2026-10-20" })).queryByRole("button")).not.toBeInTheDocument();
    expect(screen.getByText(/空白不代表可用容量/)).toBeInTheDocument();
    expect(screen.queryAllByRole("checkbox")).toHaveLength(0);
  });
  it("starts with an empty template and reopens a named period on the chosen weekdays after saving", async () => {
    const user = userEvent.setup();
    const { unmount } = render(<WeeklyReference snapshot={{ constraints: [] }} today="2026-10-21" />);
    const grid = screen.getByRole("table", { name: "七天作息参考表" });
    expect(within(grid).queryAllByRole("button")).toHaveLength(0);
    await user.click(screen.getByRole("button", { name: "调整参考模板" }));
    await user.click(screen.getByRole("button", { name: "添加参考时段" }));
    await user.type(screen.getByLabelText("名称"), "Synthetic study");
    await user.click(screen.getByRole("checkbox", { name: "星期一" }));
    await user.click(screen.getByRole("checkbox", { name: "星期日" }));
    await user.type(screen.getByLabelText("开始时间"), "06:15");
    await user.type(screen.getByLabelText("结束时间"), "07:00");
    expect(within(grid).queryByRole("button", { name: /Synthetic study/ })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "保存参考模板" }));
    expect(screen.getByRole("status")).toHaveTextContent("参考模板已保存到本机");
    unmount();
    render(<WeeklyReference snapshot={{ constraints: [] }} today="2026-11-01" />);
    for (const date of ["2026-10-26", "2026-11-01"]) {
      const cell = screen.getByRole("cell", { name: date });
      const period = within(cell).getByRole("button", { name: /Synthetic study/ });
      expect(period).toHaveAttribute("draggable", "false");
      expect(period).toHaveTextContent("06:15–07:00");
    }
    expect(screen.getAllByRole("button", { name: /Synthetic study/ })).toHaveLength(2);
    expect(agendaService.createScheduled).not.toHaveBeenCalled();
    expect(agendaService.checkIn).not.toHaveBeenCalled();
  });
  it("keeps malformed stored data untouched and reports an explicit-save failure", async () => {
    localStorage.setItem(BLOCKS_KEY, "bad-original");
    const user = userEvent.setup();
    render(<WeeklyReference snapshot={{ constraints: [] }} today="2026-10-21" />);
    expect(screen.getByRole("status")).toHaveTextContent("原内容已保留");
    await user.click(screen.getByRole("button", { name: "调整参考模板" }));
    await user.click(screen.getByRole("button", { name: "保存参考模板" }));
    expect(screen.getByRole("alert")).toHaveTextContent("请重新打开后核对");
    expect(localStorage.getItem(BLOCKS_KEY)).toBe("bad-original");
  });
  it("keeps unselected weekdays and invalid overnight time drafts from being saved", async () => {
    const user = userEvent.setup();
    render(<WeeklyReference snapshot={{ constraints: [] }} today="2026-10-21" />);
    await user.click(screen.getByRole("button", { name: "调整参考模板" }));
    await user.click(screen.getByRole("button", { name: "添加参考时段" }));
    await user.type(screen.getByLabelText("名称"), "Synthetic overnight");
    const save = screen.getByRole("button", { name: "保存参考模板" });
    await user.click(save);
    expect(screen.getByRole("alert")).toHaveTextContent("请至少选择一个星期");
    await user.click(screen.getByRole("checkbox", { name: "星期日" }));
    await user.type(screen.getByLabelText("开始时间"), "23:15");
    await user.type(screen.getByLabelText("结束时间"), "00:15");
    await user.click(save);
    expect(screen.getByRole("alert")).toHaveTextContent("跨午夜请拆为两条");
    expect(localStorage.length).toBe(0);
    await user.click(screen.getByRole("checkbox", { name: "结束于当天午夜（24:00）" }));
    await user.click(save);
    expect(within(screen.getByRole("cell", { name: "2026-10-25" })).getByRole("button", { name: /Synthetic overnight/ })).toHaveTextContent("23:15–24:00");
  });
  it("previews a legacy week, explicitly copies its periods to an editable template, and can still reopen the original", async () => {
    const original = JSON.stringify({
      wake: 510, weekdayWake: { 7: 540 }, pendingReference: "Synthetic legacy note", weeklyReference: "Synthetic week note",
      weeklyReferenceWeek: "2026-10-19", periodOverrides: { "2026-10-19:lunch": 810 }
    });
    localStorage.setItem(LEGACY_KEY, original);
    const user = userEvent.setup();
    const snapshot = { constraints: [course("Legacy fixed")] };
    const { unmount } = render(<WeeklyReference snapshot={snapshot} today="2026-10-21" />);
    let monday = screen.getByRole("cell", { name: "2026-10-19" });
    expect(within(monday).getByRole("button", { name: /午餐/ })).toHaveTextContent("13:30–14:00");
    expect(screen.getByText("Synthetic week note")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "转换本周旧模板" }));
    expect(screen.getByRole("button", { name: "下一周" })).toBeDisabled();
    expect(localStorage.getItem(BLOCKS_KEY)).toBeNull();
    await user.click(screen.getByRole("button", { name: "取消" }));
    expect(localStorage.getItem(LEGACY_KEY)).toBe(original);
    await user.click(screen.getByRole("button", { name: "转换本周旧模板" }));
    const editor = screen.getByRole("form", { name: "调整参考模板" });
    expect(within(editor).queryByText("课程 Legacy fixed")).not.toBeInTheDocument();
    const lunch = within(editor).getAllByRole("button", { name: "编辑 午餐" }).find(button => within(button.closest("li")!).queryByText("13:30–14:00"))!;
    await user.click(lunch);
    expect(within(editor).getByLabelText("开始时间")).toHaveValue("13:30");
    await user.clear(within(editor).getByLabelText("名称"));
    await user.type(within(editor).getByLabelText("名称"), "Synthetic meal");
    await user.click(within(editor).getByRole("button", { name: "保存参考模板" }));
    expect(within(monday).getByRole("button", { name: /Synthetic meal/ })).toHaveTextContent("13:30–14:00");
    expect(localStorage.getItem(LEGACY_KEY)).toBe(original);
    unmount();

    render(<WeeklyReference snapshot={snapshot} today="2026-10-21" />);
    monday = screen.getByRole("cell", { name: "2026-10-19" });
    expect(within(monday).getByRole("button", { name: /Synthetic meal/ })).toBeVisible();
    await user.click(screen.getByRole("button", { name: "查看旧模板" }));
    expect(within(monday).getByRole("button", { name: /午餐/ })).toHaveTextContent("13:30–14:00");
    expect(screen.getByText("Synthetic legacy note")).toBeVisible();
  });
  it("lets a user edit, park, restore and delete a named period, only on save", async () => {
    localStorage.setItem(BLOCKS_KEY, JSON.stringify([syntheticBlock]));
    const user = userEvent.setup();
    const snapshot = { constraints: [] };
    const { unmount } = render(<WeeklyReference snapshot={snapshot} today="2026-10-21" />);
    const editTemplate = () => user.click(screen.getByRole("button", { name: "调整参考模板" }));
    const save = () => user.click(screen.getByRole("button", { name: "保存参考模板" }));
    const card = () => screen.queryByRole("button", { name: /Synthetic routine 09:00/ });
    await editTemplate();
    await user.click(screen.getByRole("button", { name: "编辑 Synthetic routine" }));
    await user.clear(screen.getByLabelText("名称"));
    await user.type(screen.getByLabelText("名称"), "Revised routine");
    await user.click(screen.getByRole("checkbox", { name: "星期日" }));
    await user.click(screen.getByRole("checkbox", { name: "星期一" }));
    await user.click(screen.getByRole("button", { name: "停放参考时段" }));
    expect(card()).toBeVisible();
    await save();
    expect(card()).not.toBeInTheDocument();
    unmount();

    render(<WeeklyReference snapshot={snapshot} today="2026-10-21" />);
    expect(screen.queryByRole("button", { name: /Revised routine 09:00/ })).not.toBeInTheDocument();
    await editTemplate();
    expect(screen.getByText("已停放")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "恢复参考时段" }));
    await save();
    const sunday = within(screen.getByRole("cell", { name: "2026-10-25" }));
    expect(sunday.getByRole("button", { name: /Revised routine/ })).toHaveTextContent("09:00–10:00");
    await editTemplate();
    await user.click(screen.getByRole("button", { name: "删除 Revised routine" }));
    await user.click(screen.getByRole("button", { name: "取消" }));
    expect(sunday.getByRole("button", { name: /Revised routine/ })).toBeVisible();
    await editTemplate();
    await user.click(screen.getByRole("button", { name: "删除 Revised routine" }));
    await save();
    expect(sunday.queryByRole("button", { name: /Revised routine/ })).not.toBeInTheDocument();
    expect(localStorage.getItem(BLOCKS_KEY)).toBe("[]");
    expect(agendaService.createScheduled).not.toHaveBeenCalled();
    expect(agendaService.checkIn).not.toHaveBeenCalled();
  });
  it("does not overwrite an updated template when an older open editor tries to save", async () => {
    localStorage.setItem(BLOCKS_KEY, JSON.stringify([syntheticBlock]));
    const user = userEvent.setup();
    render(<WeeklyReference snapshot={{ constraints: [] }} today="2026-10-21" />);
    await user.click(screen.getByRole("button", { name: "调整参考模板" }));
    const latest = JSON.stringify([{ ...syntheticBlock, title: "Concurrent synthetic change" }]);
    localStorage.setItem(BLOCKS_KEY, latest);
    await user.click(screen.getByRole("button", { name: "保存参考模板" }));
    expect(screen.getByRole("alert")).toHaveTextContent("参考模板已变化");
    expect(localStorage.getItem(BLOCKS_KEY)).toBe(latest);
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
      expect(card).toHaveAttribute("draggable", "false");
      await userEvent.click(card);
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
  it("rejects drag interaction for both legacy and custom reference cards without changing storage", () => {
    const legacy = JSON.stringify({ wake: 510 });
    localStorage.setItem(LEGACY_KEY, legacy);
    const snapshot = { constraints: [course("class")] };
    const { unmount } = render(<WeeklyReference snapshot={snapshot} today="2026-10-21" />);
    const monday = screen.getByRole("cell", { name: "2026-10-19" });
    const tuesday = screen.getByRole("cell", { name: "2026-10-20" });
    const oldBlock = within(monday).getByRole("button", { name: /午餐/ });
    expect(oldBlock).toHaveAttribute("draggable", "false");
    expect(within(monday).getByRole("button", { name: /课程 class/ })).toHaveAttribute("draggable", "false");
    const dataTransfer = {
      types: ["application/x-scheduleos-template-period"],
      setData: vi.fn(),
      getData: () => JSON.stringify({ id: "lunch", sourceDate: "2026-10-19" })
    };
    fireEvent.dragStart(oldBlock, { dataTransfer });
    expect(dataTransfer.setData).not.toHaveBeenCalled();
    expect(fireEvent.dragOver(tuesday, { dataTransfer })).toBe(true);
    fireEvent.drop(tuesday, { dataTransfer });
    expect(localStorage.getItem(LEGACY_KEY)).toBe(legacy);
    expect(localStorage.getItem(BLOCKS_KEY)).toBeNull();
    unmount();

    const custom = JSON.stringify([syntheticBlock]);
    localStorage.setItem(BLOCKS_KEY, custom);
    render(<WeeklyReference snapshot={snapshot} today="2026-10-21" />);
    const customBlock = screen.getByRole("button", { name: /Synthetic routine/ });
    fireEvent.dragStart(customBlock, { dataTransfer });
    fireEvent.drop(screen.getByRole("cell", { name: "2026-10-20" }), { dataTransfer });
    expect(customBlock).toHaveAttribute("draggable", "false");
    expect(dataTransfer.setData).not.toHaveBeenCalled();
    expect(localStorage.getItem(BLOCKS_KEY)).toBe(custom);
    expect(agendaService.schedule).not.toHaveBeenCalled();
    expect(agendaService.updateScheduled).not.toHaveBeenCalled();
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
    localStorage.setItem(LEGACY_KEY, "bad-original");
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
    await user.click(screen.getByRole("button", { name: "Add reference period" }));
    assertPure();
    await user.click(screen.getByRole("button", { name: "Save reference template" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Enter a name for the reference period.");
    assertPure();
    await user.click(screen.getByRole("button", { name: "Delete New reference period" }));
    const write = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("blocked"); });
    try {
      await user.click(screen.getByRole("button", { name: "Save reference template" }));
      expect(screen.getByRole("alert")).toHaveTextContent("The reference template could not be saved");
      assertPure();
    } finally { write.mockRestore(); }
    await user.click(screen.getByRole("button", { name: "Save reference template" }));
    expect(screen.getByText(/No check-in tasks were created/)).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Next week" }));
    assertPure();
    expect(snapshot).toEqual(before);
    expect(Object.keys(localStorage).sort()).toEqual(["scheduleos.locale", LEGACY_KEY, BLOCKS_KEY]);
    expect(localStorage.getItem(LEGACY_KEY)).toBe("bad-original");
    expect(invoke).not.toHaveBeenCalled();
    expect(Database.load).not.toHaveBeenCalled();
  });
});
