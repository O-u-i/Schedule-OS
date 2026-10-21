import { beforeEach, describe, expect, it, vi } from "vitest";
import { open, save } from "@tauri-apps/plugin-dialog";
import { invoke } from "@tauri-apps/api/core";
import { getDatabase } from "../database/client";
import { backupService } from "./backupService";

vi.mock("@tauri-apps/plugin-dialog", () => ({ open: vi.fn(), save: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/plugin-process", () => ({ relaunch: vi.fn() }));
vi.mock("../database/client", () => ({ getDatabase: vi.fn(), closeDatabase: vi.fn() }));
const labels = { exportTitle: "Export data package", restoreTitle: "Choose a backup", packageName: "Data package", legacyName: "Legacy SQLite backup" };

describe("localized native backup dialogs", () => {
  beforeEach(() => vi.clearAllMocks());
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
});
