import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { RoutineAgendaPanel } from "./RoutineAgendaPanel";
import { getDatabase } from "../../infrastructure/database/client";
import type { RoutineEvent } from "./agendaService";
import { emitTo } from "@tauri-apps/api/event";

vi.mock("../../infrastructure/database/client", () => ({ getDatabase: vi.fn() }));
vi.mock("@tauri-apps/api/window", () => ({ getCurrentWindow: () => ({ label: "main" }) }));
vi.mock("@tauri-apps/api/event", () => ({ emitTo: vi.fn(async () => undefined) }));
const events: RoutineEvent[] = [];
const db = {
  select: vi.fn(async (sql: string) => sql.includes("status = 'scheduled'") ? events : []),
  execute: vi.fn(async (_sql: string, values: unknown[]) => {
    const [id, title, date, start, end, , stamp, duration] = values;
    events.push({ id: String(id), title: String(title), scheduledDate: String(date), startMinute: start as number | null, endMinute: end as number | null, status: "scheduled", updatedAt: String(stamp), durationMinutes: duration as number | null });
    return { rowsAffected: 1 };
  })
};
beforeEach(() => {
  events.length = 0; vi.clearAllMocks();
  Object.defineProperty(window, "__TAURI_INTERNALS__", { configurable: true, value: {} });
  vi.mocked(getDatabase).mockResolvedValue(db as never);
  Object.defineProperty(HTMLDialogElement.prototype, "showModal", { configurable: true, value(this: HTMLDialogElement) { this.setAttribute("open", ""); } });
  Object.defineProperty(HTMLDialogElement.prototype, "close", { configurable: true, value(this: HTMLDialogElement) { this.removeAttribute("open"); this.dispatchEvent(new Event("close")); } });
});
afterEach(() => { Reflect.deleteProperty(window, "__TAURI_INTERNALS__"); });

it("creates a dated half-hour event with no invented start time and reopens its persisted duration", async () => {
  const user = userEvent.setup();
  render(<RoutineAgendaPanel startDate="2026-10-26" endDate="2026-11-01" selectedDate="2026-10-27" />);
  await user.click(screen.getByRole("button", { name: "安排临时日程" }));
  const editor = screen.getByRole("dialog", { name: "临时日程编辑" });
  await user.type(within(editor).getByLabelText("事项名称"), "Record a video");
  expect(within(editor).getByLabelText("开始时间（可稍后设置）")).toHaveValue("");
  expect(within(editor).getByLabelText("时长（小时）")).toHaveAttribute("step", "0.5");
  expect(within(editor).getByLabelText("时长（小时）")).toHaveValue(0.5);
  await user.click(within(editor).getByRole("button", { name: "保存临时日程" }));
  const card = await screen.findByRole("button", { name: /Record a video/ });
  expect(card).toHaveTextContent("时间待定");
  expect(card).toHaveTextContent("0.5");
  await user.dblClick(card);
  const reopened = screen.getByRole("dialog", { name: "临时日程编辑" });
  expect(within(reopened).getByLabelText("日期")).toHaveValue("2026-10-27");
  expect(within(reopened).getByLabelText("开始时间（可稍后设置）")).toHaveValue("");
  expect(within(reopened).getByLabelText("时长（小时）")).toHaveValue(0.5);
});

it("does not offer a duplicate save when the native notification fails after persistence", async () => {
  vi.mocked(emitTo).mockRejectedValueOnce(new Error("notification unavailable"));
  const user = userEvent.setup();
  render(<RoutineAgendaPanel startDate="2026-10-26" endDate="2026-11-01" selectedDate="2026-10-27" />);
  await user.click(screen.getByRole("button", { name: "安排临时日程" }));
  const editor = screen.getByRole("dialog", { name: "临时日程编辑" });
  await user.type(within(editor).getByLabelText("事项名称"), "Saved event");
  await user.click(within(editor).getByRole("button", { name: "保存临时日程" }));
  expect(await screen.findByRole("button", { name: /Saved event/ })).toBeInTheDocument();
  expect(screen.getByRole("alert")).toHaveTextContent("已保存");
  expect(screen.getByRole("button", { name: "保存临时日程" })).toBeDisabled();
  expect(db.execute).toHaveBeenCalledTimes(1);
});

it("keeps the editor retryable when the database write itself fails", async () => {
  db.execute.mockRejectedValueOnce(new Error("database locked"));
  const user = userEvent.setup();
  render(<RoutineAgendaPanel startDate="2026-10-26" endDate="2026-11-01" selectedDate="2026-10-27" />);
  await user.click(screen.getByRole("button", { name: "安排临时日程" }));
  const editor = screen.getByRole("dialog", { name: "临时日程编辑" });
  await user.type(within(editor).getByLabelText("事项名称"), "Unsaved event");
  await user.click(within(editor).getByRole("button", { name: "保存临时日程" }));
  expect(screen.getByRole("alert")).toHaveTextContent("database locked");
  expect(screen.getByRole("button", { name: "保存临时日程" })).toBeEnabled();
  expect(events).toHaveLength(0);
});
