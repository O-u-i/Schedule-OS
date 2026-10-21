import { beforeEach, describe, expect, it, vi } from "vitest";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { syncNativeLocale } from "./localeService";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(), isTauri: vi.fn() }));
describe("native interface language", () => {
  beforeEach(() => vi.clearAllMocks());
  it("updates native labels through the supported command only in Tauri", async () => {
    vi.mocked(isTauri).mockReturnValue(false);
    await syncNativeLocale("en");
    expect(invoke).not.toHaveBeenCalled();
    vi.mocked(isTauri).mockReturnValue(true);
    await syncNativeLocale("en");
    await syncNativeLocale("zh-CN");
    expect(vi.mocked(invoke).mock.calls).toEqual([["set_interface_locale", { locale: "en" }], ["set_interface_locale", { locale: "zh-CN" }]]);
  });
  it("does not hide native synchronization failures", async () => {
    vi.mocked(isTauri).mockReturnValue(true);
    vi.mocked(invoke).mockRejectedValueOnce(new Error("synthetic native failure"));
    await expect(syncNativeLocale("en")).rejects.toThrow("synthetic native failure");
  });
});
