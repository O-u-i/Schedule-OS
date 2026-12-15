import { invoke } from "@tauri-apps/api/core";
import { open, save } from "@tauri-apps/plugin-dialog";
import { loadWeeklyTemplateRecord } from "../database/weeklyTemplateStorage";
import { isReferenceMarksKey, parseMarks } from "../database/referenceMarkStorage";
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

function storedReferenceMarkKeys(): string[] {
  return Object.keys(localStorage).filter(isReferenceMarksKey);
}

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
  const referenceMarks = Object.fromEntries(storedReferenceMarkKeys().flatMap(key => {
    try {
      const mark: unknown = JSON.parse(localStorage.getItem(key) ?? "{}");
      return [[key, parseMarks(mark)]];
    } catch { return []; }
  }));
  return JSON.stringify({ ...state, referenceMarks });
}

// Validate before apply_staged_restore: malformed UI metadata must not replace a working master.
function prepareUiState(value: string) {
  const parsed: unknown = JSON.parse(value);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("界面状态无效。");
  const state = parsed as Record<string, unknown>;
  const writes = new Map<string, string>();
  for (const key of UI_STATE_STORAGE_KEYS) {
    const candidate = state[key];
    if (candidate === undefined) continue;
    if (!Array.isArray(candidate) || !candidate.every((item) => typeof item === "string")) {
      throw new Error("文件夹折叠状态无效。");
    }
    writes.set(key, JSON.stringify(candidate));
  }
  if (state.referenceMarks !== undefined) {
    if (!state.referenceMarks || typeof state.referenceMarks !== "object" || Array.isArray(state.referenceMarks)) {
      throw new Error("参考审阅标记无效。");
    }
    for (const [key, marks] of Object.entries(state.referenceMarks)) {
      if (!isReferenceMarksKey(key)) throw new Error("参考审阅标记无效。");
      writes.set(key, JSON.stringify(parseMarks(marks, true)));
    }
  }
  return () => {
    for (const [key, data] of writes) localStorage.setItem(key, data);
    // Legacy packages have no referenceMarks. Only a successful explicit replacement retires old sources.
    if (state.referenceMarks !== undefined) {
      for (const key of storedReferenceMarkKeys()) if (!writes.has(key)) localStorage.removeItem(key);
    }
  };
}

function restoreErrorDetail(error: unknown): string {
  if (typeof error === "string" && error.trim()) return error;
  if (error instanceof Error && error.message.trim()) return error.message;
  return "未知错误";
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
      await loadWeeklyTemplateRecord();
      await invoke("export_data_package", {
        destinationPath: destination,
        uiStateJson: exportUiState(),
        exportedAt: new Date().toISOString()
      });
      return true;
    } catch (error) {
      throw new AppError("导出数据包失败，请确认目标位置可写。", error);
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
    let staged = false;
    let replaced = false;
    try {
      if (sourcePath.toLowerCase().endsWith(".zip")) {
        uiStateJson = await invoke<string>("stage_restore_package", { sourcePath });
      } else {
        await invoke("stage_restore", { sourcePath });
      }
      staged = true;
      const restoreUiState = prepareUiState(uiStateJson);
      stage = "迁移并恢复数据库";
      await invoke("apply_staged_restore");
      replaced = true;
      stage = "恢复界面状态";
      restoreUiState();
      stage = "刷新应用窗口";
      await invoke("reload_restored_views");
    } catch (error) {
      if (staged && !replaced) await invoke("discard_staged_restore").catch(() => undefined);
      if (error instanceof AppError) throw error;
      const detail = restoreErrorDetail(error);
      throw new AppError(
        replaced
          ? `数据库已经恢复，但${stage}失败：${detail}。请重新加载应用。`
          : `恢复失败（${stage}）。${detail}`,
        error
      );
    }
  }
};
