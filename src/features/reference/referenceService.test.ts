import { beforeEach, describe, expect, it, vi } from "vitest";
import { invoke } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";
import { referenceService } from "./referenceService";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/plugin-dialog", () => ({ open: vi.fn() }));

beforeEach(() => { vi.clearAllMocks(); });

describe("reference service", () => {
  it("reads the outline and the independent schedule through the native reference interface", async () => {
    vi.mocked(invoke).mockResolvedValue({ document: null, schedule: null, error: null });
    await referenceService.readWorkspace();
    await referenceService.read();
    await referenceService.refresh();
    await referenceService.readSchedule();
    expect(vi.mocked(invoke).mock.calls).toEqual([
      ["handle_reference_request", { request: { action: "read_workspace" } }],
      ["handle_reference_request", { request: { action: "read" } }],
      ["handle_reference_request", { request: { action: "refresh" } }],
      ["handle_reference_request", { request: { action: "read_schedule" } }]
    ]);
  });

  it("binds only an explicitly selected Markdown path and does nothing on cancel", async () => {
    vi.mocked(open).mockResolvedValueOnce(null).mockResolvedValueOnce("C:/vault/outline/index.md");
    vi.mocked(invoke).mockResolvedValue({ document: null, schedule: null, error: null });
    expect(await referenceService.chooseAndBind()).toBeNull();
    expect(invoke).not.toHaveBeenCalled();
    await referenceService.chooseAndBind();
    expect(invoke).toHaveBeenCalledWith("handle_reference_request", { request: { action: "bind", path: "C:/vault/outline/index.md" } });
  });
});
