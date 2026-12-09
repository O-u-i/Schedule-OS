import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { I18nProvider } from "../../shared/i18n";
import type { PlanSnapshot } from "./types";

const mocks = vi.hoisted(() => ({ read: vi.fn(), version: vi.fn(), subscribe: vi.fn() }));
vi.mock("./planService", () => ({ planService: { read: mocks.read, version: mocks.version } }));
vi.mock("../../infrastructure/events/dataChangeBus", () => ({
  subscribeDataChanged: (callback: (payload: { entity: string }) => void) => {
    mocks.subscribe(callback);
    return Promise.resolve(() => undefined);
  }
}));

import { usePlanWorkspace } from "./usePlanWorkspace";

const snapshot: PlanSnapshot = {
  master_id: "master", revision: 1, exported_at: "", exchange_directory: null, snapshot_stale: false,
  goals: [], projects: [], nodes: [], commitments: [], budgets: [], constraints: [], evidence: []
};
const wrapper = ({ children }: { children: React.ReactNode }) => <I18nProvider>{children}</I18nProvider>;

describe("plan workspace refresh state", () => {
  beforeEach(() => { vi.clearAllMocks(); mocks.read.mockResolvedValue(snapshot); });

  it("keeps the header refresh state stable while re-reading an already-loaded snapshot", async () => {
    let notify!: (payload: { entity: string }) => void;
    mocks.subscribe.mockImplementation((callback: (payload: { entity: string }) => void) => { notify = callback; });
    let finishReload!: (value: PlanSnapshot) => void;
    mocks.read.mockResolvedValueOnce(snapshot).mockImplementationOnce(() => new Promise(resolve => { finishReload = resolve; }));
    const { result } = renderHook(() => usePlanWorkspace(), { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));
    act(() => notify({ entity: "schedule" }));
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
