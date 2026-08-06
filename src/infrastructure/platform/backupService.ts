import { invoke } from "@tauri-apps/api/core";
import { open, save } from "@tauri-apps/plugin-dialog";
import { relaunch } from "@tauri-apps/plugin-process";
import Database from "@tauri-apps/plugin-sql";
import {
  closeDatabase,
  getDatabase,
  RESTORE_DATABASE_URL,
  SUPPORTED_SCHEMA_VERSION
} from "../database/client";
import { AppError } from "../../shared/errors";

interface IntegrityRow {
  integrity_check: string;
}

interface VersionRow {
  user_version: number;
}

interface TableRow {
  name: string;
}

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

export const backupService = {
  async createDataPackage(): Promise<boolean> {
    const destination = await save({
      title: "导出 Personal Schedule OS 数据包",
      defaultPath: backupFilename(),
      filters: [{ name: "Personal Schedule OS 数据包", extensions: ["zip"] }]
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

  async chooseRestoreFile(): Promise<string | null> {
    const selected = await open({
      title: "选择 Personal Schedule OS 数据包或旧版备份",
      multiple: false,
      directory: false,
      filters: [
        { name: "Personal Schedule OS 数据包", extensions: ["zip"] },
        { name: "旧版 SQLite 备份", extensions: ["sqlite3"] }
      ]
    });
    return typeof selected === "string" ? selected : null;
  },

  async validateAndRestore(sourcePath: string): Promise<void> {
    let stagedDatabase: Database | null = null;
    let uiStateJson = "{}";
    try {
      if (sourcePath.toLowerCase().endsWith(".zip")) {
        uiStateJson = await invoke<string>("stage_restore_package", { sourcePath });
      } else {
        await invoke("stage_restore", { sourcePath });
      }
      stagedDatabase = await Database.load(RESTORE_DATABASE_URL);
      const [integrity, versions, tables] = await Promise.all([
        stagedDatabase.select<IntegrityRow[]>("PRAGMA integrity_check"),
        stagedDatabase.select<VersionRow[]>("PRAGMA user_version"),
        stagedDatabase.select<TableRow[]>(
          "SELECT name FROM sqlite_master WHERE type = 'table'"
        )
      ]);
      if (integrity[0]?.integrity_check !== "ok") {
        throw new AppError("备份文件未通过 SQLite 完整性检查。");
      }
      const version = Number(versions[0]?.user_version ?? 0);
      if (version < 1 || version > SUPPORTED_SCHEMA_VERSION) {
        throw new AppError(
          version > SUPPORTED_SCHEMA_VERSION
            ? "该备份来自更高版本的应用，当前版本无法恢复。"
            : "该文件不是受支持的 Personal Schedule OS 备份。"
        );
      }
      const names = new Set(tables.map((table) => table.name));
      if (!names.has("projects") || (version >= 2 && !names.has("project_schedules"))) {
        throw new AppError("备份缺少必要的数据表。");
      }
      await stagedDatabase.close();
      stagedDatabase = null;
      const currentDatabase = await getDatabase();
      await currentDatabase.execute("PRAGMA wal_checkpoint(TRUNCATE)");
      await closeDatabase();
      await invoke("apply_staged_restore");
      restoreUiState(uiStateJson);
      await relaunch();
    } catch (error) {
      if (stagedDatabase) await stagedDatabase.close();
      await invoke("discard_staged_restore").catch(() => undefined);
      await getDatabase().catch(() => undefined);
      if (error instanceof AppError) throw error;
      throw new AppError("恢复备份失败，当前数据库未被替换。", error);
    }
  }
};
