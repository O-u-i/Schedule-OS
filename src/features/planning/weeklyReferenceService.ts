import { isTauri } from "@tauri-apps/api/core";
import { loadWeeklyTemplateRecord, readLegacyTemplateStorage, saveLocalTemplateBlocks, updateWeeklyTemplateRecord } from "../../infrastructure/database/weeklyTemplateStorage";
import { parseLocalDate } from "../../shared/dates";
import { DEFAULT_LEGACY_REFERENCE_TEMPLATE, isReferenceBlock, type LegacyReferenceTemplate, type ReferenceBlock } from "./weeklyReferenceDomain";

function validLegacy(value: unknown): value is LegacyReferenceTemplate {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const fields = value as Record<string, unknown>;
  const times = ["wake", "bedtime", "lunch", "dinner", "walk", "exerciseStart", "englishStart", "quizStart"];
  const minute = (key: string, min = 0, max = 1439) => Number.isInteger(fields[key]) && (fields[key] as number) >= min && (fields[key] as number) <= max;
  if (!times.every(key => minute(key)) || (fields.wake as number) >= (fields.bedtime as number)) return false;
  const boundedDurations: Record<string, [number, number]> = {
    sleepMinutes: [540, 720], sleepLatencyMinutes: [30, 180], preparationMinutes: [0, 180],
    runningMinutes: [15, 180], fitnessMinutes: [15, 180], ballMinutes: [15, 180]
  };
  if (!Object.entries(boundedDurations).every(([key, [min, max]]) => Number.isInteger(fields[key]) && (fields[key] as number) >= min && (fields[key] as number) <= max)) return false;
  if (!["runningDays", "fitnessDays", "ballDays"].every(key => Array.isArray(fields[key]) && (fields[key] as unknown[]).every(day => Number.isInteger(day) && Number(day) >= 1 && Number(day) <= 7))) return false;
  if (!(fields.runningDays as number[]).length || !(fields.fitnessDays as number[]).length) return false;
  if (!Number.isInteger(fields.quizDay) || ![6, 7].includes(fields.quizDay as number) || !Number.isInteger(fields.quizMinutes) || (fields.quizMinutes as number) < 15 || (fields.quizMinutes as number) > 180) return false;
  if (!["pendingReference", "weeklyReference"].every(key => typeof fields[key] === "string" && (fields[key] as string).length <= 500)) return false;
  if (typeof fields.weeklyReferenceWeek !== "string") return false;
  if (fields.weeklyReferenceWeek) try { parseLocalDate(fields.weeklyReferenceWeek); } catch { return false; }
  if (!fields.weekdayWake || typeof fields.weekdayWake !== "object" || Array.isArray(fields.weekdayWake)) return false;
  if (!fields.weekdayMeals || typeof fields.weekdayMeals !== "object" || Array.isArray(fields.weekdayMeals)) return false;
  if (!fields.periodOverrides || typeof fields.periodOverrides !== "object" || Array.isArray(fields.periodOverrides)) return false;
  return Object.entries(fields.periodOverrides).every(([key, value]) => {
    const match = /^(\d{4}-\d{2}-\d{2}):([a-z-]+)$/.exec(key);
    if (!match || !Number.isInteger(value) || (value as number) < -1 || (value as number) >= 1440) return false;
    try { parseLocalDate(match[1]); return true; } catch { return false; }
  }) && Object.entries(fields.weekdayWake).every(([day, value]) => /^[1-7]$/.test(day) && Number.isInteger(value) && (value as number) >= 0 && (value as number) < 1440) &&
    Object.entries(fields.weekdayMeals).every(([day, value]) => {
      if (!/^[1-7]$/.test(day) || !value || typeof value !== "object" || Array.isArray(value)) return false;
      const meals = value as Record<string, unknown>;
      return Object.keys(meals).every(key => key === "lunch" || key === "dinner") && Object.values(meals).every(item => Number.isInteger(item) && (item as number) >= 0 && (item as number) < 1440);
    });
}
function validBlocks(value: unknown): value is ReferenceBlock[] {
  return Array.isArray(value) && value.every(isReferenceBlock) && new Set(value.map(block => block.id)).size === value.length;
}

function readLegacy(raw: string | null): { legacy: LegacyReferenceTemplate | null; warning: string } {
  try {
    if (raw == null) return { legacy: null, warning: "" };
    const parsed: unknown = JSON.parse(raw);
    const legacy = parsed && typeof parsed === "object" && !Array.isArray(parsed) ? { ...DEFAULT_LEGACY_REFERENCE_TEMPLATE, ...parsed } : parsed;
    if (!validLegacy(legacy)) throw new Error();
    return { legacy, warning: "" };
  } catch { return { legacy: null, warning: "无法读取旧参考模板，原内容已保留。" }; }
}

function decodeTemplate(legacyRaw: string | null, blocksRaw: string | null, revision: string | null) {
  const legacy = readLegacy(legacyRaw);
  try {
    if (blocksRaw == null) return { ...legacy, blocks: null, revision };
    const blocks: unknown = JSON.parse(blocksRaw);
    if (!validBlocks(blocks)) throw new Error();
    return { ...legacy, blocks, revision };
  } catch {
    return { ...legacy, blocks: null, revision: null, warning: "无法读取自定义参考模板，原内容已保留。" };
  }
}

export const weeklyReferenceService = {
  usesDatabase: isTauri,
  readLocal() {
    try {
      const { legacy, blocks } = readLegacyTemplateStorage();
      return decodeTemplate(legacy, blocks, blocks);
    } catch {
      return { ...decodeTemplate(null, null, null), warning: "无法读取自定义参考模板，原内容已保留。" };
    }
  },
  async load() {
    const revision = await loadWeeklyTemplateRecord();
    const record = JSON.parse(revision) as { legacy?: unknown; blocks?: unknown } | null;
    if (!record || ![record.legacy, record.blocks].every(value => value === null || typeof value === "string")) {
      throw new Error("无法读取自定义参考模板，原内容已保留。");
    }
    return decodeTemplate(record.legacy as string | null, record.blocks as string | null, revision);
  },
  async save(blocks: ReferenceBlock[], expectedRevision: string | null): Promise<string> {
    if (!validBlocks(blocks)) throw new Error("参考时段数据无效，请核对名称、星期与时间。");
    const value = JSON.stringify(blocks);
    try {
      if (isTauri()) {
        if (expectedRevision !== null) {
          const revision = JSON.stringify({ ...JSON.parse(expectedRevision), blocks: value });
          if (await updateWeeklyTemplateRecord(revision, expectedRevision)) return revision;
        }
      } else if (saveLocalTemplateBlocks(value, expectedRevision)) {
        return value;
      }
    } catch { throw new Error("参考模板未能保存；请保留当前页面后重试。"); }
    throw new Error("参考模板已变化或无法读取，请重新打开后核对。");
  }
};
