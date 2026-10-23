import { parseLocalDate } from "../../shared/dates";
import { buildReferenceWeek, DEFAULT_REFERENCE_TEMPLATE, type ReferenceTemplate } from "./weeklyReferenceDomain";
import type { FixedConstraint } from "./types";

const KEY = "scheduleos.weekly-reference.v1";
function valid(value: unknown): value is ReferenceTemplate {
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
// Local reference template only; it never changes a plan, appointment, or actual.
export const weeklyReferenceService = {
  read(): { template: ReferenceTemplate; warning: string } {
    try {
      const raw = localStorage.getItem(KEY);
      if (raw == null) return { template: { ...DEFAULT_REFERENCE_TEMPLATE }, warning: "" };
      const parsed: unknown = JSON.parse(raw);
      const saved = parsed && typeof parsed === "object" && !Array.isArray(parsed) ? { ...DEFAULT_REFERENCE_TEMPLATE, ...parsed } : parsed;
      if (!valid(saved)) throw new Error();
      return { template: saved, warning: "" };
    } catch { return { template: { ...DEFAULT_REFERENCE_TEMPLATE }, warning: "无法读取本机参考模板，暂用示例；原内容未被覆盖。" }; }
  },
  save(template: ReferenceTemplate): void {
    if (!valid(template)) throw new Error("请填写有效的参考时间。");
    try { localStorage.setItem(KEY, JSON.stringify(template)); }
    catch { throw new Error("参考模板未能保存；请保留当前页面后重试。"); }
  },
  movePeriod(sourceDate: string, targetDate: string, id: string, startMinute: number, constraints: FixedConstraint[] = []): void {
    parseLocalDate(sourceDate); parseLocalDate(targetDate);
    if (!/^[a-z-]+$/.test(id) || !Number.isInteger(startMinute) || startMinute < 0 || startMinute >= 1440) throw new Error("请选择有效的半小时时段。");
    const current = this.read();
    if (current.warning) throw new Error("参考模板损坏，原内容未修改。请先导出或修复模板。");
    const periodOverrides = { ...current.template.periodOverrides };
    if (sourceDate !== targetDate) periodOverrides[`${sourceDate}:${id}`] = -1;
    periodOverrides[`${targetDate}:${id}`] = startMinute;
    const next = { ...current.template, periodOverrides };
    const placed = buildReferenceWeek(constraints, targetDate, next).find(day => day.date === targetDate)?.periods.find(period => period.id === id && period.start === startMinute);
    if (!placed) throw new Error("该半小时时段被固定安排或睡眠占用，请选择其他时段。");
    this.save(next);
  }
};
