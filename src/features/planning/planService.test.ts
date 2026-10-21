import { beforeEach, describe, expect, it, vi } from "vitest";
import { invoke } from "@tauri-apps/api/core";
import { planService } from "./planService";
import type { PlanSnapshot } from "./types";
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
describe("single planning bridge interface", () => {
  beforeEach(() => vi.clearAllMocks());
  it("reads through the side-effect-free workspace command, not schedule listRange", async () => {
    vi.mocked(invoke).mockResolvedValue({ revision: 1 }); await planService.read();
    expect(invoke).toHaveBeenCalledExactlyOnceWith("handle_plan_request", { request: { action: "read_workspace" } });
  });
  it("sends manual edits as version-bound structured packages, never direct database writes", async () => {
    vi.mocked(invoke).mockResolvedValue({ preview_token: "token" });
    await planService.previewManual({ master_id: "m", revision: 42 } as PlanSnapshot, "合成编辑", [{ entity: "goal", action: "upsert", id: "g", data: { title: "合成目标" } }]);
    expect(invoke).toHaveBeenCalledWith("handle_plan_request", { request: { action: "preview_package", package: expect.objectContaining({ protocol_version: 1, master_id: "m", base_revision: 42, source: "manual", summary: "合成编辑" }) } });
  });
});
