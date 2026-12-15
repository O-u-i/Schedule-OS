import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as changeBus from "../../infrastructure/events/dataChangeBus";
import type { ProjectSchedule } from "./domain";
const mocks = vi.hoisted(() => ({ listRange: vi.fn() }));
vi.mock("./scheduleService", () => ({ scheduleService: mocks }));
import { useScheduleWorkspace } from "./useScheduleWorkspace";
const { publishDataChanged } = changeBus;
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });
beforeEach(() => { vi.clearAllMocks(); mocks.listRange.mockResolvedValue([]); window.location.hash = ""; });
describe("calendar month navigation", () => {
  it("keeps the loaded month and retries a failed subscription on manual refresh", async () => {
    const subscribe = vi.spyOn(changeBus, "subscribeDataChanged")
      .mockRejectedValueOnce(new Error("synthetic transport detail"));
    mocks.listRange.mockResolvedValue([{ id: "kept", scheduledDate: "2031-02-10" }]);
    const { result } = renderHook(() => useScheduleWorkspace());
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.schedules[0]?.id).toBe("kept");
    expect(result.current.subscriptionError).toBe("自动刷新不可用，请重新读取。");
    await act(async () => { await result.current.reload(); });
    expect(subscribe).toHaveBeenCalledTimes(2);
    expect(result.current.subscriptionError).toBe("");
  });
  it("reads once when saving results emits several changes and explicitly refreshes in one frame", async () => {
    const { result } = renderHook(() => useScheduleWorkspace());
    await waitFor(() => expect(result.current.loading).toBe(false));
    mocks.listRange.mockClear().mockResolvedValue([{ id: "saved", scheduledDate: result.current.selectedDate }]);
    vi.useFakeTimers();
    await act(async () => {
      await publishDataChanged("schedule", "saved");
      await publishDataChanged("worktree", "project");
      await publishDataChanged("progress", "saved");
      await result.current.reload();
    });
    expect(result.current.schedules[0]?.id).toBe("saved");
    await act(async () => { vi.advanceTimersToNextFrame(); });
    expect(mocks.listRange).toHaveBeenCalledTimes(1);
  });
  it("coalesces background updates, discards invalidated responses and allows retry after errors", async () => {
    let finishOld!: (items: ProjectSchedule[]) => void;
    mocks.listRange.mockImplementationOnce(() => new Promise(resolve => { finishOld = resolve; }))
      .mockRejectedValueOnce(new Error("读取失败"));
    const { result } = renderHook(() => useScheduleWorkspace());
    vi.useFakeTimers();
    await act(async () => {
      await publishDataChanged("worktree");
      await publishDataChanged("progress");
      finishOld([{ id: "stale", scheduledDate: result.current.selectedDate } as ProjectSchedule]);
    });
    expect(result.current.schedules).toEqual([]);
    await act(async () => { vi.advanceTimersToNextFrame(); });
    expect(mocks.listRange).toHaveBeenCalledTimes(2);
    expect(result.current.error).toBe("读取失败");
    await act(async () => { await result.current.reload(); });
    expect(result.current.error).toBe("");
    expect(result.current.loading).toBe(false);
  });
  it("skips unrelated changes and clears scheduled reads on navigation and unmount", async () => {
    const { result, unmount } = renderHook(() => useScheduleWorkspace());
    await waitFor(() => expect(result.current.loading).toBe(false));
    vi.useFakeTimers();
    await act(async () => {
      await publishDataChanged("settings");
      await publishDataChanged("folder");
      vi.advanceTimersToNextFrame();
      await publishDataChanged("project");
      result.current.nextMonth();
    });
    await act(async () => { vi.advanceTimersToNextFrame(); });
    expect(mocks.listRange).toHaveBeenCalledTimes(2);
    await publishDataChanged("schedule");
    unmount();
    vi.advanceTimersToNextFrame();
    expect(mocks.listRange).toHaveBeenCalledTimes(2);
  });
  it("opens the date of a one-time event deep link instead of the current month", async () => {
    window.location.hash = "#/calendar?date=2031-02-10&event=synthetic-event";
    const { result } = renderHook(() => useScheduleWorkspace());
    expect(result.current.range.monthKey).toBe("2031-02");
    expect(result.current.selectedDate).toBe("2031-02-10");
    await waitFor(() => expect(result.current.loading).toBe(false));
  });
  it("jumps directly to February 2031", async () => {
    const { result } = renderHook(() => useScheduleWorkspace());
    act(() => { result.current.selectMonth(2031, 2); });
    expect(result.current.range.monthKey).toBe("2031-02");
    expect(result.current.selectedDate).toMatch(/^2031-02-/);
    await waitFor(() => expect(result.current.loading).toBe(false));
  });
  it("moves December into January of the next year", () => {
    const { result } = renderHook(() => useScheduleWorkspace());
    act(() => { result.current.selectMonth(2031, 12); });
    act(() => { result.current.nextMonth(); });
    expect(result.current.range.monthKey).toBe("2032-01");
  });
  it("rejects years that would silently remap through the JavaScript Date constructor", () => {
    const { result } = renderHook(() => useScheduleWorkspace());
    const original = result.current.range.monthKey;
    act(() => { expect(result.current.selectMonth(99, 1)).toBe(false); });
    expect(result.current.range.monthKey).toBe(original);
  });
  it("does not display a late response from a previous month", async () => {
    let finishOld!: (items: ProjectSchedule[]) => void;
    mocks.listRange.mockImplementationOnce(() => new Promise<ProjectSchedule[]>((resolve) => { finishOld = resolve; })).mockResolvedValue([{ id: "new", scheduledDate: "2031-02-10" }]);
    const { result } = renderHook(() => useScheduleWorkspace());
    act(() => { result.current.selectMonth(2031, 2); });
    await waitFor(() => expect(result.current.schedules[0]?.id).toBe("new"));
    await act(async () => { finishOld([{ id: "old", scheduledDate: "2026-10-10" } as ProjectSchedule]); });
    expect(result.current.schedules.map((item) => item.id)).toEqual(["new"]);
    expect(result.current.range.monthKey).toBe("2031-02");
  });
  it("does not let a stale reload invalidate a pending new month", async () => {
    let finishNew!: (items: ProjectSchedule[]) => void;
    mocks.listRange.mockResolvedValueOnce([]).mockImplementationOnce(() => new Promise<ProjectSchedule[]>((resolve) => { finishNew = resolve; })).mockResolvedValue([]);
    const { result } = renderHook(() => useScheduleWorkspace());
    await waitFor(() => expect(result.current.loading).toBe(false));
    const staleReload = result.current.reload;
    act(() => { result.current.selectMonth(2031, 2); });
    await act(async () => { await staleReload(); });
    await act(async () => { finishNew([{ id: "new", scheduledDate: "2031-02-10" } as ProjectSchedule]); });
    expect(result.current.schedules.map((item) => item.id)).toEqual(["new"]);
    expect(result.current.loading).toBe(false);
    expect(mocks.listRange).toHaveBeenCalledTimes(2);
  });
  it("keeps the loaded calendar visible while refreshing the same month", async () => {
    let finishReload!: (items: ProjectSchedule[]) => void;
    const { result } = renderHook(() => useScheduleWorkspace());
    await waitFor(() => expect(result.current.loading).toBe(false));
    mocks.listRange.mockImplementationOnce(() => new Promise(resolve => { finishReload = resolve; }));
    act(() => { void result.current.reload(); });
    await waitFor(() => expect(mocks.listRange).toHaveBeenCalledTimes(2));
    expect(result.current.loading).toBe(false);
    await act(async () => finishReload([]));
    expect(result.current.loading).toBe(false);
  });
  it("clamps the selected day for leap and common Februaries", () => {
    const { result } = renderHook(() => useScheduleWorkspace());
    act(() => { result.current.setSelectedDate("2026-01-31"); });
    act(() => { result.current.selectMonth(2032, 2); });
    expect(result.current.selectedDate).toBe("2032-02-29");
    act(() => { result.current.selectMonth(2031, 2); });
    expect(result.current.selectedDate).toBe("2031-02-28");
    expect(result.current.range.days).not.toContain("2031-02-29");
  });
  it("keeps valid dates at both supported year boundaries", () => {
    const { result } = renderHook(() => useScheduleWorkspace());
    act(() => { result.current.selectMonth(1900, 1); });
    expect(result.current.canPrevious).toBe(false);
    act(() => result.current.previousMonth());
    expect(result.current.range.monthKey).toBe("1900-01");
    expect(result.current.range.days[0]).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    act(() => { result.current.selectMonth(9998, 12); });
    expect(result.current.canNext).toBe(false);
    act(() => result.current.nextMonth());
    expect(result.current.range.monthKey).toBe("9998-12");
    expect(result.current.range.days[41]).toMatch(/^9999-01-/);
  });
  it("rejects malformed year and month numbers without changing the current range", () => {
    const { result } = renderHook(() => useScheduleWorkspace());
    const original=result.current.range.monthKey;
    for (const [year,month] of [[1899,1],[9999,1],[2031,0],[2031,13],[2031,2.5],[NaN,2],[Infinity,2]]) {
      act(() => { expect(result.current.selectMonth(year,month)).toBe(false); });
    }
    expect(result.current.range.monthKey).toBe(original);
  });
  it("reselects the current month and returns both month and date to today", () => {
    vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date(2026,9,19,12));
    const { result } = renderHook(() => useScheduleWorkspace());
    act(() => { expect(result.current.selectMonth(2026,10)).toBe(true); });
    expect(result.current.selectedDate).toBe("2026-10-19");
    act(() => { result.current.selectMonth(2031,2); });
    act(() => { result.current.currentMonth(); });
    expect(result.current.range.monthKey).toBe("2026-10");
    expect(result.current.selectedDate).toBe("2026-10-19");
  });
  it("ignores an older error after the newest month has loaded", async () => {
    let rejectOld!: (error: Error) => void;
    mocks.listRange.mockImplementationOnce(() => new Promise<ProjectSchedule[]>((_resolve,reject) => { rejectOld=reject; })).mockResolvedValue([]);
    const { result }=renderHook(() => useScheduleWorkspace());
    act(() => { result.current.selectMonth(2031,2); });
    await waitFor(() => expect(result.current.loading).toBe(false));
    await act(async () => { rejectOld(new Error("old error")); });
    expect(result.current.error).toBe(""); expect(result.current.range.monthKey).toBe("2031-02");
  });
});
