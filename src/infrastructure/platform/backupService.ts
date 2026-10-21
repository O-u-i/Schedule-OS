import { invoke } from "@tauri-apps/api/core";
import { open, save } from "@tauri-apps/plugin-dialog";
import { relaunch } from "@tauri-apps/plugin-process";
import { closeDatabase, getDatabase } from "../database/client";
import { AppError } from "../../shared/errors";

export interface BackupDialogLabels {
  exportTitle: string;
  restoreTitle: string;
  packageName: string;
  legacyName: string;
}
const DEFAULT_DIALOG_LABELS: BackupDialogLabels = {
  exportTitle: "导出 Personal Schedule OS 数据包",
  restoreTitle: "选择 Personal Schedule OS 数据包或旧版备份",
  packageName: "Personal Schedule OS 数据包",
  legacyName: "旧版 SQLite 备份"
};

function backupFilename(): string {
  const value = new Date();
  const date = [
    value.getFullYear(),
    String(value.getMonth() + 1).padStart(2, "0"),
    String(value.getDate()).padStart(2, "0")
  ].join("");
  const time = [
    String(value.getHours()).padStart(2, "0"),
    String(value.getMinutes()).padStart(2, "0"),
    String(value.getSeconds()).padStart(2, "0")
  ].join("");
  return `personal-schedule-os-data-${date}-${time}.zip`;
}

const UI_STATE_STORAGE_KEYS = [
  "schedule-collapsed-folder-ids",
  "worktree-collapsed-folder-ids"
] as const;

function exportUiState(): string {
  const state = Object.fromEntries(
    UI_STATE_STORAGE_KEYS.map((key) => {
      try {
        const parsed: unknown = JSON.parse(localStorage.getItem(key) ?? "[]");
        return [
          key,
          Array.isArray(parsed)
            ? parsed.filter((value): value is string => typeof value === "string")
            : []
        ];
      } catch {
        return [key, []];
      }
    })
  );
  return JSON.stringify(state);
}

function restoreUiState(value: string): void {
  const parsed: unknown = JSON.parse(value);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return;
  for (const key of UI_STATE_STORAGE_KEYS) {
    const candidate = (parsed as Record<string, unknown>)[key];
    if (Array.isArray(candidate) && candidate.every((item) => typeof item === "string")) {
      localStorage.setItem(key, JSON.stringify(candidate));
    }
  }
}

function restoreErrorDetail(error: unknown): string {
  if (typeof error === "string" && error.trim()) return error;
  if (error instanceof Error && error.message.trim()) return error.message;
  try {
    return JSON.stringify(error);
  } catch {
    return "未知错误";
  }
}

export const backupService = {
  async createDataPackage(labels: BackupDialogLabels = DEFAULT_DIALOG_LABELS): Promise<boolean> {
    const destination = await save({
      title: labels.exportTitle,
      defaultPath: backupFilename(),
      filters: [{ name: labels.packageName, extensions: ["zip"] }]
    });
    if (!destination) return false;

    try {
      const db = await getDatabase();
      await db.execute("PRAGMA wal_checkpoint(TRUNCATE)");
      await closeDatabase();
      await invoke("export_data_package", {
        destinationPath: destination,
        uiStateJson: exportUiState(),
        exportedAt: new Date().toISOString()
      });
      return true;
    } catch (error) {
      throw new AppError("导出数据包失败，请确认目标位置可写。", error);
    } finally {
      await getDatabase();
    }
  },

  async chooseRestoreFile(labels: BackupDialogLabels = DEFAULT_DIALOG_LABELS): Promise<string | null> {
    const selected = await open({
      title: labels.restoreTitle,
      multiple: false,
      directory: false,
      filters: [
        { name: labels.packageName, extensions: ["zip"] },
        { name: labels.legacyName, extensions: ["sqlite3"] }
      ]
    });
    return typeof selected === "string" ? selected : null;
  },

  async validateAndRestore(sourcePath: string): Promise<void> {
    let uiStateJson = "{}";
    let stage = "读取并校验数据包";
    let replaced = false;
    try {
      if (sourcePath.toLowerCase().endsWith(".zip")) {
        uiStateJson = await invoke<string>("stage_restore_package", { sourcePath });
      } else {
        await invoke("stage_restore", { sourcePath });
      }
      stage = "关闭当前数据库";
      const currentDatabase = await getDatabase();
        // A database restored on another computer may already be read-only or
        // have unusable WAL state. A failed checkpoint must not prevent the
        // user from replacing it with the selected backup.
        await currentDatabase.execute("PRAGMA wal_checkpoint(TRUNCATE)").catch(() => undefined);
        await closeDatabase();
      stage = "替换并验证数据库";
      await invoke("apply_staged_restore");
      replaced = true;
      stage = "恢复界面状态";
      restoreUiState(uiStateJson);
      stage = "重新启动应用";
      await relaunch();
    } catch (error) {
      if (!replaced) await invoke("discard_staged_restore").catch(() => undefined);
      await getDatabase().catch(() => undefined);
      if (error instanceof AppError) throw error;
      const detail = restoreErrorDetail(error);
      throw new AppError(
        replaced
          ? `数据库已经恢复，但${stage}失败：${detail}。请完全退出应用后重新打开。`
          : `恢复失败（${stage}）：${detail}。当前数据库未被替换。`,
        error
      );
    }
  }
};
