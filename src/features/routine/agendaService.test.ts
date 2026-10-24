import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { agendaService } from "./agendaService";
import { getDatabase } from "../../infrastructure/database/client";

vi.mock("../../infrastructure/database/client", () => ({ getDatabase: vi.fn() }));
const db = { select: vi.fn(), execute: vi.fn() };
beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 9, 21, 12));
  vi.clearAllMocks();
  vi.mocked(getDatabase).mockResolvedValue(db as never);
});
afterEach(() => { vi.useRealTimers(); });

describe("one-time agenda items", () => {
  it("keeps an unscheduled item in a shared pending pool and schedules it once without a project", async () => {
    db.execute.mockResolvedValueOnce({ rowsAffected: 1 });
    await agendaService.schedule("event-1", { date: "2026-10-22", startMinute: 1200, endMinute: null, expectedUpdatedAt: "v1" });
    expect(db.execute).toHaveBeenCalledWith(expect.stringContaining("UPDATE agenda_items"), ["2026-10-22", 1200, null, expect.any(String), "event-1", "v1", null]);
    expect(db.execute.mock.calls[0][0]).not.toMatch(/project|work_node|folder/i);
  });
  it("rejects a repeated consume so linked pending cards cannot create duplicate appointments", async () => {
    db.execute.mockResolvedValueOnce({ rowsAffected: 0 });
    await expect(agendaService.schedule("event-1", { date: "2026-10-22", startMinute: 1200, endMinute: null, expectedUpdatedAt: "stale" })).rejects.toThrow("事项已变更，请刷新后重试。");
  });
  it("places a pending item on a calendar date as one agenda record at the default time", async () => {
    db.execute.mockResolvedValueOnce({ rowsAffected: 1 });
    await agendaService.placeOnCalendarDate({ id: "event-1", title: "FE paper", scheduledDate: null, startMinute: null, endMinute: null, status: "pending", updatedAt: "v1" }, "2026-10-23");
    expect(db.execute).toHaveBeenCalledTimes(1);
    expect(db.execute).toHaveBeenCalledWith(expect.stringContaining("UPDATE agenda_items"), ["2026-10-23", 540, null, expect.any(String), "event-1", "v1", null]);
    expect(db.execute.mock.calls[0][0]).not.toMatch(/INSERT|project|work_node|folder/i);
  });
  it("moves an existing calendar item to another date without changing its time or creating a duplicate", async () => {
    db.execute.mockResolvedValueOnce({ rowsAffected: 1 });
    await agendaService.placeOnCalendarDate({ id: "event-1", title: "FE meeting", scheduledDate: "2026-10-22", startMinute: 1200, endMinute: 1260, status: "scheduled", updatedAt: "v2" }, "2026-10-23");
    expect(db.execute).toHaveBeenCalledTimes(1);
    expect(db.execute).toHaveBeenCalledWith(expect.stringContaining("UPDATE agenda_items"), ["FE meeting", "2026-10-23", 1200, 1260, expect.any(String), "event-1", "v2", null]);
  });
  it("validates local dates, time ranges and titles before writing", async () => {
    await expect(agendaService.createPending("   ")).rejects.toThrow("请输入临时事项名称。");
    await expect(agendaService.createScheduled({ title: "FE meeting", date: "2026-02-30", startMinute: 1200, endMinute: null })).rejects.toThrow("日期不存在");
    await expect(agendaService.updateScheduled("e", { title: "Meeting", date: "2026-10-22", startMinute: 1200, endMinute: 1199, expectedUpdatedAt: "v1" })).rejects.toThrow("结束时间须晚于开始时间。");
    expect(db.execute).not.toHaveBeenCalled();
  });
  it("rejects non-half-hour durations before writing, including an untimed event", async () => {
    await expect(agendaService.createScheduled({ title: "Video", date: "2026-10-27", startMinute: null, endMinute: null, durationMinutes: 15 })).rejects.toThrow("时长须按半小时递增。");
    await expect(agendaService.updateScheduled("video", { title: "Video", date: "2026-10-27", startMinute: 540, endMinute: null, durationMinutes: 45, expectedUpdatedAt: "v1" })).rejects.toThrow("时长须按半小时递增。");
    expect(db.execute).not.toHaveBeenCalled();
  });
  it("keeps an untimed half-hour event untimed when moving it to another calendar date", async () => {
    db.execute.mockResolvedValueOnce({ rowsAffected: 1 });
    await agendaService.placeOnCalendarDate({ id: "video", title: "Video", scheduledDate: "2026-10-27", startMinute: null, endMinute: null, durationMinutes: 30, status: "scheduled", updatedAt: "v1" }, "2026-10-28");
    expect(db.execute).toHaveBeenCalledWith(expect.stringContaining("UPDATE agenda_items"), ["Video", "2026-10-28", null, null, expect.any(String), "video", "v1", 30]);
  });
  it("records daily routine check-in only through the explicit action and preserves its first timestamp on retry", async () => {
    db.execute.mockResolvedValueOnce({ rowsAffected: 1 });
    await agendaService.checkIn("2026-10-21");
    expect(db.execute).toHaveBeenCalledWith(expect.stringContaining("INSERT OR IGNORE INTO routine_checkins"), ["2026-10-21", expect.any(String)]);
  });
  it("rejects routine check-ins outside today without writing", async () => {
    await expect(agendaService.checkIn("2026-10-20")).rejects.toThrow("只可完成今天的作息打卡。");
    await expect(agendaService.checkIn("2026-10-22")).rejects.toThrow("只可完成今天的作息打卡。");
    expect(db.execute).not.toHaveBeenCalled();
  });
});
