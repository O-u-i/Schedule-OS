import { addDays, parseLocalDate, toLocalDateKey, weekRange } from "../../shared/dates";
import type { FixedConstraint } from "./types";

export interface ReferenceTemplate { wake: number; bedtime: number; lunch: number; dinner: number; walk: number }
export const DEFAULT_REFERENCE_TEMPLATE: ReferenceTemplate = { wake: 480, bedtime: 1410, lunch: 750, dinner: 1080, walk: 990 };
export interface ReferencePeriod { id: string; title: string; start: number; end: number; kind: "fixed" | "suggestion"; lane: number; lanes: number }
export interface ReferenceDay { date: string; periods: ReferencePeriod[]; earlyStart: boolean; overlaps: boolean; unavailable: string[] }
export const referenceClock = (minute: number) => `${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`;

function fixedForDate(constraints: FixedConstraint[], date: string): ReferencePeriod[] {
  const weekday = parseLocalDate(date).getDay() || 7;
  return constraints.filter(item => item.status === "active" && item.day_of_week === weekday && (!item.start_date || item.start_date <= date) && (!item.end_date || item.end_date >= date) && Number.isInteger(item.start_minute) && Number.isInteger(item.end_minute) && item.start_minute >= 0 && item.end_minute <= 1440 && item.end_minute > item.start_minute).map(item => ({ id: item.id, title: item.title, start: item.start_minute, end: item.end_minute, kind: "fixed", lane: 0, lanes: 1 }));
}
function wakeForDay(constraints: FixedConstraint[], date: string, preferred: number): number {
  const first = Math.min(...fixedForDate(constraints, date).map(item => item.start), 1440);
  // One hour is an editable-reference example, never a claim about travel time.
  return Math.max(0, Math.min(preferred, first - 60));
}
function freeSlot(periods: ReferencePeriod[], preferred: number, duration: number, first: number, last: number): number | undefined {
  const candidates = Array.from({ length: Math.max(0, Math.floor((last - first - duration) / 15) + 1) }, (_, index) => first + index * 15).sort((a, b) => Math.abs(a - preferred) - Math.abs(b - preferred) || a - b);
  return candidates.find(start => periods.every(item => start + duration <= item.start || start >= item.end));
}
function withLanes(periods: ReferencePeriod[]): ReferencePeriod[] {
  const sorted = periods.slice().sort((a, b) => a.start - b.start || a.end - b.end || a.id.localeCompare(b.id));
  let group: ReferencePeriod[] = [], groupEnd = -1;
  const finish = () => { const lanes = Math.max(1, ...group.map(item => item.lane + 1)); group.forEach(item => { item.lanes = lanes; }); group = []; };
  for (const item of sorted) {
    if (item.start >= groupEnd) finish();
    const occupied = new Set(group.filter(previous => previous.start + Math.max(55, previous.end - previous.start) > item.start).map(previous => previous.lane));
    while (occupied.has(item.lane)) item.lane++;
    group.push(item); groupEnd = Math.max(groupEnd, item.start + Math.max(55, item.end - item.start));
  }
  finish(); return sorted;
}

export function buildReferenceWeek(constraints: FixedConstraint[], anchor: string, template: ReferenceTemplate = DEFAULT_REFERENCE_TEMPLATE): ReferenceDay[] {
  return weekRange(parseLocalDate(anchor)).days.map(date => {
    const periods = fixedForDate(constraints, date);
    const overlaps = periods.some((item, index) => periods.slice(index + 1).some(other => item.start < other.end && item.end > other.start));
    const wake = wakeForDay(constraints, date, template.wake);
    const nextDate = toLocalDateKey(addDays(parseLocalDate(date), 1));
    const bedtime = Math.max(0, template.bedtime - (template.wake - wakeForDay(constraints, nextDate, template.wake)));
    const unavailable: string[] = [];
    const suggest = (id: string, title: string, preferred: number, duration: number, first: number, last: number) => {
      const start = freeSlot(periods, preferred, duration, Math.max(wake, first), Math.min(bedtime, last));
      if (start == null) unavailable.push(title);
      else periods.push({ id, title, start, end: start + duration, kind: "suggestion", lane: 0, lanes: 1 });
    };
    suggest("morning", "起床与早餐", wake, 30, wake, Math.min(wake + 60, 1440));
    suggest("lunch", "午餐", template.lunch, 30, 660, 930);
    suggest("dinner", "晚餐", template.dinner, 30, 990, 1290);
    suggest("walk", "散步与舒展（可选）", template.walk, 15, 900, 1260);
    suggest("winddown", "放松准备休息", bedtime - 30, 30, Math.max(wake, bedtime - 90), bedtime);
    if (bedtime < 1440 && periods.every(item => item.end <= bedtime || item.start >= 1440)) periods.push({ id: "rest", title: "休息参考", start: bedtime, end: 1440, kind: "suggestion", lane: 0, lanes: 1 });
    else unavailable.push("休息参考");
    return { date, periods: withLanes(periods), earlyStart: wake < template.wake, overlaps, unavailable };
  });
}
