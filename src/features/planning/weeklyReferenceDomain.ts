import { addDays, parseLocalDate, toLocalDateKey, weekRange } from "../../shared/dates";
import type { FixedConstraint } from "./types";

export interface LegacyReferenceTemplate {
  wake: number; bedtime: number; lunch: number; dinner: number; walk: number;
  sleepMinutes: number; sleepLatencyMinutes: number; preparationMinutes: number;
  weekdayWake: Partial<Record<number, number>>;
  weekdayMeals: Partial<Record<number, { lunch?: number; dinner?: number }>>;
  runningDays: number[]; fitnessDays: number[]; ballDays: number[];
  periodOverrides: Record<string, number>;
  exerciseStart: number; runningMinutes: number; fitnessMinutes: number; ballMinutes: number;
  englishStart: number; quizDay: number; quizStart: number; quizMinutes: number;
  pendingReference: string; weeklyReference: string; weeklyReferenceWeek: string;
}
export const DEFAULT_LEGACY_REFERENCE_TEMPLATE: LegacyReferenceTemplate = {
  wake: 450, bedtime: 1350, lunch: 750, dinner: 1080, walk: 990,
  sleepMinutes: 540, sleepLatencyMinutes: 30, preparationMinutes: 60, weekdayWake: {}, weekdayMeals: {},
  runningDays: [6], fitnessDays: [3], ballDays: [], periodOverrides: {},
  exerciseStart: 990, runningMinutes: 30, fitnessMinutes: 30, ballMinutes: 60,
  englishStart: 1140, quizDay: 7, quizStart: 900, quizMinutes: 30,
  pendingReference: "", weeklyReference: "", weeklyReferenceWeek: ""
};
export interface ReferenceBlock {
  id: string;
  title: string;
  days: number[];
  start: number;
  end: number;
  parked: boolean;
}
export interface ReferencePeriod { id: string; title: string; start: number; end: number; kind: "fixed" | "suggestion" | "sleep" | "exercise" | "agenda" | "template"; lane: number; lanes: number; endUnknown?: boolean }
interface ReferenceDay { date: string; periods: ReferencePeriod[]; overlaps: boolean }
interface LegacyReferenceDay extends ReferenceDay { earlyStart: boolean; unavailable: string[]; sleepMinutes: number; sleepLatencyMinutes: number; sleepStart: number }
type ReferenceAppointment = ReferencePeriod & { date: string };
export const referenceClock = (minute: number) => `${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`;
const LEGACY_DAY_START = 7 * 60;

export function isReferenceBlock(value: unknown): value is ReferenceBlock {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const { id, title, days, start, end, parked } = value as ReferenceBlock;
  return typeof id === "string" && id.trim().length > 0 &&
    typeof title === "string" && title.trim().length > 0 && title.length <= 500 &&
    Array.isArray(days) && new Set(days).size === days.length &&
    days.every(day => Number.isInteger(day) && day >= 1 && day <= 7) &&
    typeof parked === "boolean" && (parked || days.length > 0) &&
    Number.isInteger(start) && Number.isInteger(end) && start >= 0 && end <= 1440 && end > start;
}

export function buildReferenceWeek(constraints: FixedConstraint[], anchor: string, blocks: ReferenceBlock[] = [], appointments: ReferenceAppointment[] = []): ReferenceDay[] {
  return weekRange(parseLocalDate(anchor)).days.map((date, index) => {
    const periods: ReferencePeriod[] = blocks
      .filter(block => !block.parked && block.days.includes(index + 1))
      .map(({ id, title, start, end }) => ({ id, title, start, end, kind: "template", lane: 0, lanes: 1 }));
    return { date, ...layoutReferencePeriods([...fixedForDate(constraints, date), ...periods, ...appointments.filter(item => item.date === date)]) };
  });
}

export function copyLegacyReferenceBlocks(days: LegacyReferenceDay[]): ReferenceBlock[] {
  const blocks = new Map<string, ReferenceBlock>();
  days.forEach((day, index) => {
    for (const period of day.periods) {
      if (period.kind === "fixed" || period.kind === "agenda") continue;
      const id = `${period.id}:${period.start}:${period.end}`;
      const block = blocks.get(id);
      if (block) block.days.push(index + 1);
      else blocks.set(id, { id, title: period.title, days: [index + 1], start: period.start, end: period.end, parked: false });
    }
  });
  return [...blocks.values()];
}

function fixedForDate(constraints: FixedConstraint[], date: string): ReferencePeriod[] {
  const weekday = parseLocalDate(date).getDay() || 7;
  return constraints.filter(item => item.status === "active" && item.day_of_week === weekday && (!item.start_date || item.start_date <= date) && (!item.end_date || item.end_date >= date) && Number.isInteger(item.start_minute) && Number.isInteger(item.end_minute) && item.start_minute >= 0 && item.end_minute <= 1440 && item.end_minute > item.start_minute).map(item => ({ id: item.id, title: item.title, start: item.start_minute, end: item.end_minute, kind: "fixed", lane: 0, lanes: 1 }));
}
function wakeForDay(constraints: FixedConstraint[], date: string, template: LegacyReferenceTemplate): number {
  const fixed = fixedForDate(constraints, date);
  const first = fixed.length ? Math.min(...fixed.map(item => item.start)) : undefined;
  const weekday = parseLocalDate(date).getDay() || 7;
  const preferred = template.weekdayWake[weekday] ?? template.wake;
  return Math.max(0, Math.min(preferred, first === undefined ? preferred : first - template.preparationMinutes));
}
function mealForDay(date: string, meal: "lunch" | "dinner", template: LegacyReferenceTemplate): number {
  const weekday = parseLocalDate(date).getDay() || 7;
  return template.weekdayMeals[weekday]?.[meal] ?? template[meal];
}
function freeSlot(periods: ReferencePeriod[], preferred: number, duration: number, first: number, last: number, exact = false): number | undefined {
  if (exact) return preferred >= first && preferred + duration <= last && periods.every(item => preferred + duration <= item.start || !item.endUnknown && preferred >= item.end) ? preferred : undefined;
  const candidates = Array.from({ length: Math.max(0, Math.floor((last - first - duration) / 15) + 1) }, (_, index) => first + index * 15).sort((a, b) => Math.abs(a - preferred) - Math.abs(b - preferred) || a - b);
  return candidates.find(start => periods.every(item => start + duration <= item.start || !item.endUnknown && start >= item.end));
}
function withLanes(periods: ReferencePeriod[]): ReferencePeriod[] {
  const sorted = periods.map(item => ({ ...item, lane: 0, lanes: 1 })).sort((a, b) => a.start - b.start || effectiveEnd(a) - effectiveEnd(b) || a.id.localeCompare(b.id));
  let group: ReferencePeriod[] = [], groupEnd = -1;
  const finish = () => { const lanes = Math.max(1, ...group.map(item => item.lane + 1)); group.forEach(item => { item.lanes = lanes; }); group = []; };
  for (const item of sorted) {
    if (item.start >= groupEnd) finish();
    const occupied = new Set(group.filter(previous => effectiveEnd(previous) > item.start).map(previous => previous.lane));
    while (occupied.has(item.lane)) item.lane++;
    group.push(item); groupEnd = Math.max(groupEnd, effectiveEnd(item));
  }
  finish(); return sorted;
}
function effectiveEnd(period: ReferencePeriod): number {
  return period.endUnknown ? Math.max(period.end, period.start + 1) : period.end;
}
export function layoutReferencePeriods(periods: ReferencePeriod[]) {
  const positioned = withLanes(periods);
  const overlaps = positioned.some((item, index) => positioned.slice(index + 1).some(other => item.start < effectiveEnd(other) && effectiveEnd(item) > other.start));
  return { periods: positioned, overlaps };
}

export function buildLegacyReferenceWeek(constraints: FixedConstraint[], anchor: string, template: LegacyReferenceTemplate = DEFAULT_LEGACY_REFERENCE_TEMPLATE, appointments: ReferenceAppointment[] = []): LegacyReferenceDay[] {
  return weekRange(parseLocalDate(anchor)).days.map(date => {
    const periods = fixedForDate(constraints, date);
    const wake = wakeForDay(constraints, date, template);
    const nextDate = toLocalDateKey(addDays(parseLocalDate(date), 1));
    const nextWake = wakeForDay(constraints, nextDate, template);
    const currentSleepStart = wake - template.sleepMinutes;
    const bedtime = 1440 + nextWake - template.sleepMinutes;
    const onset = bedtime - template.sleepLatencyMinutes;
    const unavailable: string[] = [];
    const protect = (id: string, title: string, start: number, end: number) => {
      const clippedStart = Math.max(0, start), clippedEnd = Math.min(1440, end);
      if (clippedEnd > clippedStart) periods.push({ id, title, start: clippedStart, end: clippedEnd, kind: "sleep", lane: 0, lanes: 1 });
    };
    const firstFixedStart = periods.filter(item => item.kind === "fixed").reduce((first, item) => Math.min(first, item.start), 1440);
    if (firstFixedStart < template.wake + template.preparationMinutes) {
      const preparationStart = Math.max(wake + 15, firstFixedStart - template.preparationMinutes);
      if (preparationStart < firstFixedStart) periods.push({ id: "early-preparation", title: "课前准备", start: preparationStart, end: firstFixedStart, kind: "suggestion", lane: 0, lanes: 1 });
    }
    protect("sleep-morning", "睡眠（跨午夜）", currentSleepStart, Math.min(wake, LEGACY_DAY_START));
    protect("sleep-after-7", "睡眠（9小时）", Math.max(LEGACY_DAY_START, currentSleepStart), wake);
    protect("winddown-morning", "入睡缓冲", currentSleepStart - template.sleepLatencyMinutes, currentSleepStart);
    protect("winddown", "入睡缓冲", onset, bedtime);
    protect("rest", "睡眠（跨午夜）", bedtime, 1440);
    const overrideKey = (id: string) => `${date}:${id}`;
    const hasOverride = (id: string) => Object.hasOwn(template.periodOverrides, overrideKey(id));
    const isSuppressed = (id: string) => template.periodOverrides[overrideKey(id)] === -1;
    const suggest = (id: string, title: string, preferred: number, duration: number, first: number, last: number) => {
      if (isSuppressed(id)) return;
      const override = template.periodOverrides[overrideKey(id)];
      const desired = override === undefined ? preferred : override;
      const start = freeSlot(periods, desired, duration, Math.max(wake, first), Math.min(1440, onset, last), override !== undefined);
      if (start == null) unavailable.push(title);
      else {
        const period: ReferencePeriod = { id, title, start, end: start + duration, kind: ["running", "fitness", "ball"].includes(id) ? "exercise" : "suggestion", lane: 0, lanes: 1 };
        periods.push(period);
        return period;
      }
    };
    const weekday = parseLocalDate(date).getDay() || 7;
    const morning = suggest("morning", "起床与洗漱", wake, 15, wake, Math.min(wake + 60, 1440));
    const running = (template.runningDays.includes(weekday) || hasOverride("running")) && !isSuppressed("running")
      ? suggest("running", "晨跑（必要参考）", morning?.end ?? wake + 15, template.runningMinutes, morning?.end ?? wake + 15, Math.max(660, wake + 180))
      : undefined;
    const breakfastStart = running?.end ?? morning?.end ?? wake + 15;
    suggest("breakfast", "早餐", breakfastStart, 30, breakfastStart, Math.max(660, wake + 240));
    suggest("lunch", "午餐", mealForDay(date, "lunch", template), 30, 660, 930);
    suggest("dinner", "晚餐", mealForDay(date, "dinner", template), 30, 990, 1290);
    suggest("walk", "散步与舒展（可选）", template.walk, 15, 900, 1260);
    if ((template.fitnessDays.includes(weekday) || hasOverride("fitness")) && !isSuppressed("fitness")) suggest("fitness", "健身（每周必要参考）", template.exerciseStart, template.fitnessMinutes, wake + 60, onset);
    if ((template.ballDays.includes(weekday) || hasOverride("ball")) && !isSuppressed("ball")) suggest("ball", "球类运动（可选）", template.exerciseStart, template.ballMinutes, wake + 60, onset);
    suggest("english", "背英语（1小时）", template.englishStart, 60, breakfastStart + 30, onset);
    if ((weekday === template.quizDay || hasOverride("weekend-quiz")) && !isSuppressed("weekend-quiz")) suggest("weekend-quiz", "周末小考（可调示例）", template.quizStart, template.quizMinutes, breakfastStart + 30, onset);
    // A moved one-off must not silently regenerate the user's routine. Show conflicts instead.
    const layout = layoutReferencePeriods([...periods, ...appointments.filter(item => item.date === date)]);
    return { date, ...layout, earlyStart: wake < template.wake, unavailable, sleepMinutes: template.sleepMinutes, sleepLatencyMinutes: template.sleepLatencyMinutes, sleepStart: bedtime };
  });
}
