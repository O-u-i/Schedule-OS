import { afterEach, expect, it, vi } from "vitest";
import { emitTo, listen } from "@tauri-apps/api/event";
import { publishDataChanged, subscribeDataChanged } from "./dataChangeBus";

const context = vi.hoisted(() => ({ label: "main" }));
vi.mock("@tauri-apps/api/window", () => ({ getCurrentWindow: () => context }));
vi.mock("@tauri-apps/api/event", () => ({
  emit: vi.fn(), emitTo: vi.fn(), listen: vi.fn(async () => vi.fn())
}));
afterEach(() => {
  vi.clearAllMocks();
  Reflect.deleteProperty(window, "__TAURI_INTERNALS__");
});

it.each([["main", "widget"], ["widget", "main"]])("notifies %s locally once and targets only %s over IPC", async (local, remote) => {
  context.label = local;
  Object.defineProperty(window, "__TAURI_INTERNALS__", { configurable: true, value: {} });
  const changed = vi.fn();
  const release = await subscribeDataChanged(changed);
  try {
    await publishDataChanged("schedule", "s1");
    expect(changed).toHaveBeenCalledTimes(1);
    expect(emitTo).toHaveBeenCalledWith(remote, "schedule-data-changed", { entity: "schedule", id: "s1" });
    const [event, receive, options] = vi.mocked(listen).mock.calls[0];
    expect(options?.target).toEqual({ kind: "WebviewWindow", label: local });
    receive({ event, id: 1, payload: { entity: "progress", id: "p1" } });
    expect(changed).toHaveBeenLastCalledWith({ entity: "progress", id: "p1" });
  } finally { release(); }
  await publishDataChanged("schedule");
  expect(changed).toHaveBeenCalledTimes(2);
});

it("does not leave a DOM subscription behind when the native listener fails", async () => {
  Object.defineProperty(window, "__TAURI_INTERNALS__", { configurable: true, value: {} });
  vi.mocked(listen).mockRejectedValueOnce(new Error("offline"));
  const changed = vi.fn();
  await expect(subscribeDataChanged(changed)).rejects.toThrow("offline");
  Reflect.deleteProperty(window, "__TAURI_INTERNALS__");
  await publishDataChanged("settings");
  expect(changed).not.toHaveBeenCalled();
});
