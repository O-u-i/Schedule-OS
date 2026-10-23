import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { I18nProvider } from "../../shared/i18n";
import type { PlanSnapshot } from "./types";

const mocks = vi.hoisted(() => ({ read: vi.fn(), subscribe: vi.fn() }));
vi.mock("./planService", () => ({ planService: { read: mocks.read } }));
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
});
