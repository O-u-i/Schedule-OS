import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { I18nProvider } from "../../shared/i18n";
import type { PlanSnapshot } from "./types";

const mocks = vi.hoisted(() => ({ read: vi.fn(), version: vi.fn(), subscribe: vi.fn() }));
vi.mock("./planService", () => ({ planService: { read: mocks.read, version: mocks.version } }));
vi.mock("../../infrastructure/events/dataChangeBus", () => ({ subscribeDataChanged: mocks.subscribe }));

import { usePlanWorkspace } from "./usePlanWorkspace";

const snapshot: PlanSnapshot = {
  master_id: "master", revision: 1, exported_at: "", exchange_directory: null, snapshot_stale: false,
  goals: [], projects: [], nodes: [], commitments: [], budgets: [], constraints: [], evidence: []
};
const wrapper = ({ children }: { children: React.ReactNode }) => <I18nProvider>{children}</I18nProvider>;

describe("plan workspace refresh state", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.read.mockResolvedValue(snapshot);
    mocks.subscribe.mockResolvedValue(() => undefined);
  });

  it("releases a late StrictMode subscription without leaking stale callbacks", async () => {
    let finish!: (release: () => void) => void;
    const first = vi.fn();
    const second = vi.fn();
    mocks.subscribe.mockReturnValueOnce(new Promise(resolve => { finish = resolve; })).mockResolvedValueOnce(second);
    const { unmount } = renderHook(() => usePlanWorkspace(), { reactStrictMode: true });
    await act(async () => { mocks.subscribe.mock.calls[0][0]({ entity: "project" }); finish(first); });
    expect(first).toHaveBeenCalledOnce();
    expect(second).not.toHaveBeenCalled();
    expect(mocks.read).toHaveBeenCalledOnce();
    unmount();
    expect(second).toHaveBeenCalledOnce();
  });

  it("coalesces concurrent changes into a trailing read and waits for its result", async () => {
    let finish!: (value: PlanSnapshot) => void;
    const latest = { ...snapshot, revision: 3 };
    mocks.read.mockReturnValueOnce(new Promise(resolve => { finish = resolve; })).mockResolvedValue(latest);
    const { result } = renderHook(() => usePlanWorkspace());
    await act(async () => {});
    let settled = false;
    let saving!: Promise<void>;
    await act(async () => {
      const notify = mocks.subscribe.mock.calls[0][0];
      notify({ entity: "project" });
      notify({ entity: "progress" });
      saving = result.current.reload().then(() => { settled = true; });
    });
    expect(mocks.read).toHaveBeenCalledOnce();
    expect(settled).toBe(false);
    await act(async () => { finish(snapshot); await saving; });
    expect(mocks.read).toHaveBeenCalledTimes(2);
    expect(result.current.snapshot).toEqual(latest);
    expect(result.current.loading).toBe(false);
  });

  it("prioritizes preview reads, then refreshes without discarding visible data on failure", async () => {
    let finish!: (value: PlanSnapshot) => void;
    const fresh = { ...snapshot, revision: 2 };
    const { result } = renderHook(() => usePlanWorkspace());
    await act(async () => {});
    mocks.read.mockReturnValueOnce(new Promise(resolve => { finish = resolve; })).mockRejectedValueOnce(new Error("主本暂不可读"));
    const preview = result.current.readForPreview();
    const refresh = result.current.reload();
    expect(mocks.read).toHaveBeenCalledTimes(2);
    await act(async () => {
      finish(fresh);
      await expect(preview).resolves.toEqual(fresh);
      await refresh;
    });
    expect(result.current.snapshot).toEqual(fresh);
    expect(result.current.error).toBe("主本暂不可读");
    expect(result.current.loading).toBe(false);
  });

  it("does not replace preview data with a late background snapshot", async () => {
    let finish!: (value: PlanSnapshot) => void;
    const { result } = renderHook(() => usePlanWorkspace());
    await act(async () => {});
    const fresh = { ...snapshot, revision: 4 };
    mocks.read.mockReturnValueOnce(new Promise(resolve => { finish = resolve; })).mockResolvedValueOnce(fresh);
    const background = result.current.reload();
    await act(async () => {
      await expect(result.current.readForPreview()).resolves.toEqual(fresh);
      finish(snapshot);
      await background;
    });
    expect(result.current.snapshot).toEqual(fresh);
    expect(result.current.error).toBe("");
  });

  it("keeps the header refresh state stable while re-reading an already-loaded snapshot", async () => {
    let finishReload!: (value: PlanSnapshot) => void;
    mocks.read.mockResolvedValueOnce(snapshot).mockImplementationOnce(() => new Promise(resolve => { finishReload = resolve; }));
    const { result } = renderHook(() => usePlanWorkspace(), { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));
    act(() => mocks.subscribe.mock.calls[0][0]({ entity: "schedule" }));
    await waitFor(() => expect(mocks.read).toHaveBeenCalledTimes(2));
    expect(result.current.loading).toBe(false);
    await act(async () => finishReload(snapshot));
    expect(result.current.snapshot).toEqual(snapshot);
  });

  it("reloads only changed versions while the plan is visible", async () => {
    vi.useFakeTimers();
    const visibility = vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
    const changed = { ...snapshot, revision: 2 };
    mocks.version.mockResolvedValueOnce({ master_id: "master", revision: 1 })
      .mockResolvedValue({ master_id: "master", revision: 2 });
    mocks.read.mockResolvedValueOnce(snapshot).mockResolvedValue(changed);
    const { result, unmount } = renderHook(() => usePlanWorkspace({ pollLive: true }), { wrapper });
    try {
      await act(async () => {});
      await act(async () => vi.advanceTimersByTimeAsync(5000));
      expect(mocks.read).toHaveBeenCalledTimes(1);
      visibility.mockReturnValue("hidden");
      await act(async () => vi.advanceTimersByTimeAsync(5000));
      expect(mocks.version).toHaveBeenCalledTimes(1);
      visibility.mockReturnValue("visible");
      await act(async () => vi.advanceTimersByTimeAsync(5000));
      expect(result.current.snapshot).toEqual(changed);
      expect(result.current.loading).toBe(false);
    } finally {
      unmount();
      visibility.mockRestore();
      vi.useRealTimers();
    }
  });
});
