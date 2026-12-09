import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RoutineAgendaPanel } from "./RoutineAgendaPanel";
import { agendaService, type RoutineEvent } from "./agendaService";
import { planService } from "../planning/planService";

vi.mock("./agendaService", () => ({ agendaService: {
  listPending: vi.fn(), listRange: vi.fn(), getCheckin: vi.fn(),
  createPending: vi.fn(), createScheduled: vi.fn(), schedule: vi.fn(),
  updateScheduled: vi.fn(), cancel: vi.fn(), checkIn: vi.fn()
} }));
vi.mock("../../shared/dates", async importOriginal => ({ ...await importOriginal<typeof import("../../shared/dates")>(), todayKey: () => "2026-01-21" }));
vi.mock("../planning/planService", () => ({ planService: { version: vi.fn() } }));

const scheduled: RoutineEvent = { id: "one-off", title: "One-time meeting", scheduledDate: "2026-01-22", startMinute: 1200, endMinute: null, status: "scheduled", updatedAt: "v1" };
const props = { startDate: "2026-01-19", endDate: "2026-01-25", selectedDate: "2026-01-21" };
describe("one-time agenda UI", () => {
  beforeEach(() => {
    localStorage.clear(); vi.clearAllMocks();
    Object.defineProperty(window, "__TAURI_INTERNALS__", { configurable: true, value: {} });
    vi.mocked(agendaService.listPending).mockResolvedValue([]);
    vi.mocked(agendaService.listRange).mockResolvedValue([scheduled]);
    vi.mocked(agendaService.getCheckin).mockResolvedValue(null);
  });
  afterEach(() => { Reflect.deleteProperty(window, "__TAURI_INTERNALS__"); });

  it("keeps scheduled events read-only here and removes direct date/time settings", async () => {
    const user = userEvent.setup(); render(<RoutineAgendaPanel {...props} />);
    await user.click(await screen.findByRole("button", { name: /One-time meeting/ }));
    expect(screen.getByLabelText("新建临时事项")).toBeInTheDocument();
    expect(screen.queryByLabelText("日期")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("开始")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("结束时间（可留空）")).not.toBeInTheDocument();
    expect(agendaService.createScheduled).not.toHaveBeenCalled();
    expect(agendaService.updateScheduled).not.toHaveBeenCalled();
  });

  it("creates title-only pending items that can be dragged without entering the project system", async () => {
    const pending = { ...scheduled, id: "pending", title: "Arrange me", status: "pending" as const, scheduledDate: null, startMinute: null, endMinute: null };
    vi.mocked(agendaService.createPending).mockResolvedValue("pending");
    vi.mocked(agendaService.listPending).mockResolvedValueOnce([]).mockResolvedValue([pending]);
    const user = userEvent.setup(); render(<RoutineAgendaPanel {...props} />);
    await user.type(screen.getByLabelText("新建临时事项"), "Arrange me");
    await user.click(screen.getByRole("button", { name: "添加" }));
    await waitFor(() => expect(agendaService.createPending).toHaveBeenCalledWith("Arrange me"));
    expect(await screen.findByRole("button", { name: /Arrange me/ })).toHaveAttribute("draggable", "true");
    expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
    expect(agendaService.createScheduled).not.toHaveBeenCalled();
    expect(agendaService.schedule).not.toHaveBeenCalled();
  });

  it("shows a check-in command only today and preserves explicit one-click recording", async () => {
    const user = userEvent.setup(); const { rerender } = render(<RoutineAgendaPanel {...props} />);
    expect(agendaService.checkIn).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "完成本日作息打卡" }));
    await waitFor(() => expect(agendaService.checkIn).toHaveBeenCalledWith("2026-01-21"));
    rerender(<RoutineAgendaPanel {...props} selectedDate="2026-01-20" />);
    expect(screen.queryByRole("button", { name: "完成本日作息打卡" })).not.toBeInTheDocument();
    rerender(<RoutineAgendaPanel {...props} selectedDate="2026-01-22" />);
    expect(screen.queryByRole("button", { name: "完成本日作息打卡" })).not.toBeInTheDocument();
  });

  it("uses identical event identity and date for links in both views, and calendar follows selected date", async () => {
    const { rerender } = render(<RoutineAgendaPanel {...props} />);
    expect(await screen.findByRole("link", { name: "在日历中查看" })).toHaveAttribute("href", "#/calendar?date=2026-01-22&event=one-off");
    expect(screen.getByText(/2026-01-22 20:00 · 结束时间待定/)).toBeInTheDocument();
    rerender(<RoutineAgendaPanel {...props} scope="day" />);
    expect(screen.queryByRole("button", { name: /One-time meeting/ })).not.toBeInTheDocument();
    rerender(<RoutineAgendaPanel {...props} scope="day" selectedDate="2026-01-22" />);
    expect(await screen.findByRole("link", { name: "在周参考中查看" })).toHaveAttribute("href", "#/weekly?date=2026-01-22&event=one-off");
  });

  it("keeps scheduled items on their calendar board instead of duplicating them in the side panel", async () => {
    const onEventsChange = vi.fn();
    render(<RoutineAgendaPanel {...props} showScheduledEvents={false} onEventsChange={onEventsChange} />);
    await waitFor(() => expect(onEventsChange).toHaveBeenCalledWith([scheduled]));
    expect(screen.queryByRole("region", { name: "对应日期的临时日程" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /在日历中查看/ })).not.toBeInTheDocument();
  });

  it("updates the calendar's agenda on external saves without clearing a draft", async () => {
    vi.useFakeTimers();
    const visibility = vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
    vi.mocked(planService.version).mockResolvedValue({ master_id: "synthetic", revision: 1 });
    const onEventsChange = vi.fn();
    const mounted = render(<RoutineAgendaPanel {...props} showScheduledEvents={false} onEventsChange={onEventsChange} />);
    try {
      await act(async () => vi.advanceTimersByTimeAsync(5000));
      fireEvent.change(screen.getByLabelText("新建临时事项"), { target: { value: "Unsaved draft" } });
      const external = { ...scheduled, id: "from-dot", title: "External one-time agenda" };
      vi.mocked(agendaService.listRange).mockResolvedValue([scheduled, external]);
      vi.mocked(planService.version).mockResolvedValue({ master_id: "synthetic", revision: 2 });
      await act(async () => vi.advanceTimersByTimeAsync(5000));
      expect(onEventsChange).toHaveBeenLastCalledWith([scheduled, external]);
      expect(screen.getByLabelText("新建临时事项")).toHaveValue("Unsaved draft");
    } finally {
      mounted.unmount();
      visibility.mockRestore();
      vi.useRealTimers();
    }
  });

  it("does not encourage duplicate creation when a post-save refresh fails", async () => {
    const user = userEvent.setup(); render(<RoutineAgendaPanel {...props} />);
    await screen.findByRole("button", { name: /One-time meeting/ });
    vi.mocked(agendaService.listRange).mockRejectedValue(new Error("read unavailable"));
    vi.mocked(agendaService.createPending).mockResolvedValue("another");
    await user.type(screen.getByLabelText("新建临时事项"), "Another event");
    await user.click(screen.getByRole("button", { name: "添加" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("已保存，但列表刷新失败");
    expect(agendaService.createPending).toHaveBeenCalledTimes(1);
  });
});
