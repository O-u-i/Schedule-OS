import { afterEach, expect, it, vi } from "vitest";
import { windowService } from "./windowService";
import { windowStateRepository } from "../database/windowStateRepository";

const widget = vi.hoisted(() => ({
  onMoved: vi.fn(), onResized: vi.fn(), outerPosition: vi.fn(), innerSize: vi.fn(), scaleFactor: vi.fn()
}));
vi.mock("@tauri-apps/api/window", () => ({ getCurrentWindow: () => widget }));
vi.mock("../database/windowStateRepository", () => ({ windowStateRepository: { save: vi.fn() } }));
afterEach(() => { vi.useRealTimers(); vi.clearAllMocks(); });

it("unsubscribes movement if resize registration fails", async () => {
  const release = vi.fn();
  widget.onMoved.mockResolvedValueOnce(release);
  widget.onResized.mockRejectedValueOnce(new Error("unavailable"));
  await expect(windowService.watchWidgetState(() => true, vi.fn())).rejects.toThrow("unavailable");
  expect(release).toHaveBeenCalledOnce();
});

it("coalesces widget changes, reports failed saves and cancels delayed writes on close", async () => {
  vi.useFakeTimers();
  widget.onMoved.mockResolvedValueOnce(vi.fn());
  widget.onResized.mockResolvedValueOnce(vi.fn());
  widget.outerPosition.mockResolvedValue({ x: 20, y: 60 });
  widget.innerSize.mockResolvedValue({ width: 680, height: 560 });
  widget.scaleFactor.mockResolvedValue(2);
  const failure = new Error("save failed");
  vi.mocked(windowStateRepository.save).mockRejectedValueOnce(failure);
  const report = vi.fn();
  const stop = await windowService.watchWidgetState(() => true, report);
  const move = widget.onMoved.mock.calls[0][0];
  move();
  widget.onResized.mock.calls[0][0]();
  await vi.advanceTimersByTimeAsync(350);
  expect(windowStateRepository.save).toHaveBeenCalledWith({
    label: "widget", x: 10, y: 30, width: 340, height: 280, alwaysOnTop: true
  });
  expect(report).toHaveBeenCalledWith(failure);
  move();
  stop();
  await vi.advanceTimersByTimeAsync(350);
  expect(windowStateRepository.save).toHaveBeenCalledOnce();
});
