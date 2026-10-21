import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { WeeklyReference } from "./WeeklyReference";
import { buildReferenceWeek, DEFAULT_REFERENCE_TEMPLATE } from "./weeklyReferenceDomain";
import { weeklyReferenceService } from "./weeklyReferenceService";
import { I18nProvider } from "../../shared/i18n";
import { invoke } from "@tauri-apps/api/core";
import Database from "@tauri-apps/plugin-sql";
import type { FixedConstraint } from "./types";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(), isTauri: () => false }));
vi.mock("@tauri-apps/plugin-sql", () => ({ default: { load: vi.fn() } }));

const course = (id: string, day = 1, start = 480, end = 600): FixedConstraint => ({ id, title: `课程 ${id}`, day_of_week: day, start_minute: start, end_minute: end, start_date: null, end_date: null, status: "active" });

describe("weekly reference, separate from check-ins", () => {
  beforeEach(() => { localStorage.clear(); vi.clearAllMocks(); });
  it("renders seven real weekdays from fixed periods and navigates weeks without writes", async () => {
    const setItem = vi.spyOn(Storage.prototype, "setItem");
    const snapshot = { constraints: [course("Monday"), course("Sunday", 7)] };
    const before = structuredClone(snapshot);
    render(<WeeklyReference snapshot={snapshot} today="2026-10-21" />);
    const grid = screen.getByRole("table", { name: "七天作息参考表" });
    expect(within(grid).getAllByRole("columnheader")).toHaveLength(8);
    expect(within(grid).getByText("课程 Monday")).toBeInTheDocument();
    expect(within(grid).getByText("课程 Sunday")).toBeInTheDocument();
    expect(screen.getByText(/只作参考/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "下一周" }));
    expect(screen.getByText("2026-10-26 — 2026-11-01")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "本周" }));
    expect(snapshot).toEqual(before);
    expect(setItem).not.toHaveBeenCalled();
    setItem.mockRestore();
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
    expect(days[0].periods.find(item => item.id === "morning")).toMatchObject({ start: 420, end: 450 });
    expect(days[6].periods.find(item => item.id === "rest")).toMatchObject({ start: 1350, end: 1440 });
    for (const day of days) for (const suggestion of day.periods.filter(item => item.kind === "suggestion")) {
      expect(day.periods.filter(item => item.kind === "fixed").every(item => suggestion.end <= item.start || suggestion.start >= item.end)).toBe(true);
    }
    expect(constraints).toEqual(original);
  });
  it("does not call an unregistered day free time or force suggestions into a full fixed day", () => {
    const days = buildReferenceWeek([course("all-day", 1, 0, 1440)], "2026-10-21");
    expect(days[0].periods).toHaveLength(1);
    expect(days[0].unavailable).toContain("午餐");
    expect(days[4].periods.every(item => item.kind === "suggestion")).toBe(true);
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
    expect(screen.getByRole("status")).toHaveTextContent("参考模板已保存到本机，未创建打卡任务。");
    expect(weeklyReferenceService.read().template.wake).toBe(510);
    expect(Object.keys(localStorage)).toEqual(["scheduleos.weekly-reference.v1"]);
    unmount();
    render(<WeeklyReference snapshot={{ constraints: [] }} today="2026-11-01" />);
    expect(screen.getAllByText((_, element) => element?.tagName === "TIME" && element.textContent === "08:30–09:00")).toHaveLength(7);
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
    expect(localStorage.length).toBe(0);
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
