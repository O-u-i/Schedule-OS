import { act, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { WeeklyReference } from "./WeeklyReference";
import { agendaRepository } from "../../infrastructure/database/agendaRepository";
import { agendaService, type RoutineEvent } from "../routine/agendaService";
import { todayKey } from "../../shared/dates";
import { planService } from "./planService";

vi.mock("../../infrastructure/database/agendaRepository", () => ({ agendaRepository: {
  listPending: vi.fn(), listRange: vi.fn(), getCheckin: vi.fn(),
  create: vi.fn(), schedule: vi.fn(), update: vi.fn(), cancel: vi.fn(), checkIn: vi.fn()
} }));
vi.mock("@tauri-apps/api/window", () => ({ getCurrentWindow: () => ({ label: "main" }) }));
vi.mock("@tauri-apps/api/event", () => ({ emitTo: vi.fn(async () => undefined) }));
vi.mock("./planService", () => ({ planService: { version: vi.fn() } }));

const pending: RoutineEvent = {
  id: "synthetic-pending", title: "Synthetic appointment", scheduledDate: null,
  startMinute: null, endMinute: null, durationMinutes: null, status: "pending", updatedAt: "v1"
};
const previousHash = window.location.hash;
const dialogMethods = ["showModal", "close"] as const;
const dialogDescriptors = dialogMethods.map(method => Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, method));
let items: RoutineEvent[];

beforeEach(() => {
  localStorage.clear();
  window.location.hash = "";
  vi.clearAllMocks();
  items = [];
  Object.defineProperty(window, "__TAURI_INTERNALS__", { configurable: true, value: {} });
  Object.defineProperty(HTMLDialogElement.prototype, "showModal", { configurable: true, value(this: HTMLDialogElement) { this.setAttribute("open", ""); } });
  Object.defineProperty(HTMLDialogElement.prototype, "close", { configurable: true, value(this: HTMLDialogElement) { this.removeAttribute("open"); this.dispatchEvent(new Event("close")); } });
  vi.mocked(agendaRepository.listPending).mockImplementation(async () => items.filter(item => item.status === "pending"));
  vi.mocked(agendaRepository.listRange).mockImplementation(async (start, end) => items.filter(item => item.status === "scheduled" && item.scheduledDate! >= start && item.scheduledDate! <= end));
  vi.mocked(agendaRepository.getCheckin).mockResolvedValue(null);
  vi.mocked(agendaRepository.schedule).mockImplementation(async (id, date, start, end, stamp, expected, duration) => {
    const item = items.find(item => item.id === id && item.status === "pending" && item.updatedAt === expected);
    if (!item) return 0;
    items = items.map(current => current === item ? { ...item, scheduledDate: date, startMinute: start, endMinute: end, durationMinutes: duration, status: "scheduled", updatedAt: stamp } : current);
    return 1;
  });
  vi.mocked(agendaRepository.update).mockImplementation(async (id, title, date, start, end, stamp, expected, duration) => {
    const item = items.find(item => item.id === id && item.status === "scheduled" && item.updatedAt === expected);
    if (!item) return 0;
    items = items.map(current => current === item ? { ...item, title, scheduledDate: date, startMinute: start, endMinute: end, durationMinutes: duration, updatedAt: stamp } : current);
    return 1;
  });
});

afterEach(() => {
  window.location.hash = previousHash;
  Reflect.deleteProperty(window, "__TAURI_INTERNALS__");
  dialogMethods.forEach((method, index) => {
    const descriptor = dialogDescriptors[index];
    if (descriptor) Object.defineProperty(HTMLDialogElement.prototype, method, descriptor);
    else Reflect.deleteProperty(HTMLDialogElement.prototype, method);
  });
});

it("schedules a pending item once through the date editor, leaving unspecified time and duration unset", async () => {
  items = [pending];
  const user = userEvent.setup();
  const { unmount } = render(<WeeklyReference snapshot={{ constraints: [] }} today="2026-10-21" />);
  const card = await screen.findByRole("button", { name: "Synthetic appointment" });
  card.focus();
  await user.keyboard("{Enter}");
  const editor = screen.getByRole("dialog", { name: "临时日程编辑" });
  expect(within(editor).getByLabelText("开始时间（可稍后设置）")).toHaveValue("");
  expect(within(editor).getByLabelText("时长（小时）")).toHaveValue(null);
  fireEvent.change(within(editor).getByLabelText("日期"), { target: { value: "2026-10-25" } });
  await user.click(within(editor).getByRole("button", { name: "保存临时日程" }));
  expect(await screen.findByRole("button", { name: /Synthetic appointment 时间待定/ })).toBeVisible();
  unmount();

  render(<WeeklyReference snapshot={{ constraints: [] }} today="2026-10-25" />);
  expect(await screen.findByRole("button", { name: /Synthetic appointment 时间待定/ })).toBeVisible();
  expect(screen.queryByRole("button", { name: "Synthetic appointment" })).not.toBeInTheDocument();
  expect(await agendaService.listPending()).toEqual([]);
  expect(await agendaService.listRange("2026-10-19", "2026-11-01")).toMatchObject([
    { id: pending.id, scheduledDate: "2026-10-25", startMinute: null, endMinute: null, durationMinutes: null }
  ]);
  expect(localStorage.length).toBe(0);
});

it("picks up a newly saved external one-time event without reopening the week", async () => {
  vi.useFakeTimers();
  const visibility = vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
  vi.mocked(planService.version).mockResolvedValue({ master_id: "synthetic", revision: 1 });
  const mounted = render(<WeeklyReference snapshot={{ constraints: [] }} today="2026-10-21" />);
  try {
    await act(async () => vi.advanceTimersByTimeAsync(5000));
    expect(screen.queryByRole("button", { name: /Synthetic appointment/ })).not.toBeInTheDocument();
    items = [{ ...pending, status: "scheduled", scheduledDate: "2026-10-25", updatedAt: "v2" }];
    vi.mocked(planService.version).mockResolvedValue({ master_id: "synthetic", revision: 2 });
    await act(async () => vi.advanceTimersByTimeAsync(5000));
    expect(screen.getByRole("button", { name: /Synthetic appointment 时间待定/ })).toBeVisible();
  } finally {
    mounted.unmount();
    visibility.mockRestore();
    vi.useRealTimers();
  }
});

it("moves the linked one-time event to the chosen calendar date across a week boundary and keeps its duration", async () => {
  const item: RoutineEvent = {
    ...pending, id: "synthetic-move", title: "Synthetic move", status: "scheduled",
    scheduledDate: "2026-10-25", startMinute: 780, endMinute: 840
  };
  items = [item];
  window.location.hash = "#/weekly?date=2026-10-25&event=synthetic-move";
  const user = userEvent.setup();
  const { unmount } = render(<WeeklyReference snapshot={{ constraints: [] }} today="2026-10-21" />);
  const details = await screen.findByRole("dialog", { name: "详情" });
  expect(within(details).getByText("13:00–14:00")).toBeVisible();
  await user.click(within(details).getByRole("button", { name: "调整时间与时长" }));
  const editor = within(screen.getByRole("dialog", { name: "临时日程编辑" }));
  expect(editor.getByLabelText("时长（小时）")).toHaveValue(1);
  fireEvent.change(editor.getByLabelText("日期"), { target: { value: "2026-10-26" } });
  fireEvent.change(editor.getByLabelText("开始时间（可稍后设置）"), { target: { value: "00:30" } });
  await user.click(editor.getByRole("button", { name: "保存临时日程" }));
  expect(screen.queryByRole("button", { name: /Synthetic move/ })).not.toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "下一周" }));
  const monday = within(screen.getByRole("cell", { name: "2026-10-26" }));
  const moved = await monday.findByRole("button", { name: /Synthetic move/ });
  expect(moved).toHaveTextContent("00:30–01:30");
  expect(moved).toHaveAttribute("draggable", "false");
  expect(await agendaService.listRange("2026-10-19", "2026-11-08")).toMatchObject([
    { id: item.id, scheduledDate: "2026-10-26", startMinute: 30, endMinute: 90, durationMinutes: 60 }
  ]);
  expect(localStorage.length).toBe(0);
  unmount();

  window.location.hash = "#/weekly?date=2026-10-26&event=synthetic-move";
  render(<WeeklyReference snapshot={{ constraints: [] }} today="2026-10-21" />);
  const reopened = await screen.findByRole("dialog", { name: "详情" });
  expect(within(reopened).getByText("2026-10-26")).toBeVisible();
  expect(within(reopened).getByText("00:30–01:30")).toBeVisible();
});

it("leaves routine check-in at the existing explicit action for today", async () => {
  const today = todayKey();
  vi.mocked(agendaRepository.checkIn).mockImplementation(async (_date, stamp) => {
    vi.mocked(agendaRepository.getCheckin).mockResolvedValue(stamp);
  });
  const user = userEvent.setup();
  render(<WeeklyReference snapshot={{ constraints: [] }} today={today} />);
  expect(agendaRepository.checkIn).not.toHaveBeenCalled();
  await user.click(screen.getByRole("button", { name: "完成本日作息打卡" }));
  expect(await screen.findByText("作息已打卡")).toBeVisible();
  expect(agendaRepository.checkIn).toHaveBeenCalledWith(today, expect.any(String));
  expect(localStorage.length).toBe(0);
});
