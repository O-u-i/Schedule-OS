import { beforeEach, describe, expect, it, vi } from "vitest";
import { open, save } from "@tauri-apps/plugin-dialog";
import { invoke } from "@tauri-apps/api/core";
import { relaunch } from "@tauri-apps/plugin-process";
import { getDatabase } from "../database/client";
import { backupService } from "./backupService";

vi.mock("@tauri-apps/plugin-dialog", () => ({ open: vi.fn(), save: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/plugin-process", () => ({ relaunch: vi.fn() }));
vi.mock("../database/client", () => ({ getDatabase: vi.fn(), closeDatabase: vi.fn() }));
const labels = { exportTitle: "Export data package", restoreTitle: "Choose a backup", packageName: "Data package", legacyName: "Legacy SQLite backup" };

describe("localized native backup dialogs", () => {
  beforeEach(() => { vi.clearAllMocks(); localStorage.clear(); });
  const marksKey = `scheduleos.reference-marks.v1.${"a".repeat(64)}`;
  const mark = { review: "reviewed", rating: 3 };

  it("exports only valid reference marks, never extra note fields or unrelated storage", async () => {
    vi.mocked(save).mockResolvedValue("synthetic.zip");
    vi.mocked(getDatabase).mockResolvedValue({
      select: async () => [{ value: "{}" }]
    } as unknown as Awaited<ReturnType<typeof getDatabase>>);
    const stored = {
      "theme:one": { ...mark, note: "synthetic-private" },
      "project:two": { ...mark, rating: -1 },
      "stage:three": { ...mark, review: ["unseen"] },
      "synthetic-private": mark
    };
    localStorage.setItem(marksKey, JSON.stringify(stored));
    localStorage.setItem("another-app", "synthetic-private");
    await backupService.createDataPackage();
    const args = vi.mocked(invoke).mock.calls[0][1] as { uiStateJson: string };
    expect(JSON.parse(args.uiStateJson).referenceMarks).toEqual({ [marksKey]: { "theme:one": mark } });
    expect(args.uiStateJson).not.toContain("synthetic-private");
    expect(JSON.parse(localStorage.getItem(marksKey)!)).toEqual(stored);
  });

  it("rejects malformed review data before swapping the database or clearing existing marks", async () => {
    localStorage.setItem(marksKey, JSON.stringify({ "theme:one": mark }));
    vi.mocked(invoke).mockImplementation(async (command) =>
      command === "stage_restore_package" ? JSON.stringify({ referenceMarks: {
        [marksKey]: { "theme:one": { review: "wrong", rating: 2 } }
      } }) : undefined
    );
    await expect(backupService.validateAndRestore("synthetic.zip")).rejects.toThrow(/审阅标记/);
    expect(vi.mocked(invoke).mock.calls.map(([command]) => command)).toEqual([
      "stage_restore_package", "discard_staged_restore"
    ]);
    expect(JSON.parse(localStorage.getItem(marksKey)!)).toEqual({ "theme:one": mark });
  });

  it("restores only recognized fields and keeps old sources until replacement writes succeed", async () => {
    const previous = `scheduleos.reference-marks.v1.${"b".repeat(64)}`;
    localStorage.setItem(previous, JSON.stringify({ "stage:old": mark }));
    vi.mocked(invoke).mockImplementation(async (command) => command === "stage_restore_package"
      ? JSON.stringify({ referenceMarks: { [marksKey]: { "theme:one": { ...mark, extra: "synthetic-private" } } } })
      : undefined);
    const save = vi.spyOn(Storage.prototype, "setItem").mockImplementationOnce(() => { throw new Error("quota"); });
    try {
      await expect(backupService.validateAndRestore("synthetic.zip")).rejects.toThrow(/数据库已经恢复/);
      expect(localStorage.getItem(previous)).not.toBeNull();
      expect(invoke).not.toHaveBeenCalledWith("discard_staged_restore");
    } finally { save.mockRestore(); }
    await backupService.validateAndRestore("synthetic.zip");
    expect(localStorage.getItem(previous)).toBeNull();
    expect(JSON.parse(localStorage.getItem(marksKey)!)).toEqual({ "theme:one": mark });
  });
  it("uses supplied labels and preserves cancellation without database access", async () => {
    vi.mocked(save).mockResolvedValue(null);
    vi.mocked(open).mockResolvedValue(null);
    expect(await backupService.createDataPackage(labels)).toBe(false);
    expect(save).toHaveBeenCalledWith(expect.objectContaining({ title: labels.exportTitle, filters: [{ name: labels.packageName, extensions: ["zip"] }] }));
    expect(await backupService.chooseRestoreFile(labels)).toBeNull();
    expect(open).toHaveBeenCalledWith(expect.objectContaining({ title: labels.restoreTitle, multiple: false, directory: false, filters: [{ name: labels.packageName, extensions: ["zip"] }, { name: labels.legacyName, extensions: ["sqlite3"] }] }));
    expect(getDatabase).not.toHaveBeenCalled();
    expect(invoke).not.toHaveBeenCalled();
  });

  it("applies a validated package and reloads the desktop views in the same process", async () => {
    localStorage.clear();
    localStorage.setItem(marksKey, JSON.stringify({ "theme:one": mark }));
    vi.mocked(invoke).mockImplementation(async (command) =>
      command === "stage_restore_package" ? '{"worktree-collapsed-folder-ids":["synthetic-folder"]}' : undefined
    );

    await backupService.validateAndRestore("synthetic.zip");

    expect(vi.mocked(invoke).mock.calls.map(([command]) => command)).toEqual([
      "stage_restore_package", "apply_staged_restore", "reload_restored_views"
    ]);
    expect(localStorage.getItem("worktree-collapsed-folder-ids")).toBe('["synthetic-folder"]');
    expect(JSON.parse(localStorage.getItem(marksKey)!)).toEqual({ "theme:one": mark });
    expect(getDatabase).not.toHaveBeenCalled();
    expect(relaunch).not.toHaveBeenCalled();
  });
});
