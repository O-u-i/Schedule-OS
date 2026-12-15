import { addDays, parseLocalDate, toLocalDateKey } from "../../shared/dates";
import type { PlanNode } from "./types";

export const HORIZONS = [
  { id: "7d", label: "1 周" }, { id: "1m", label: "1 个月" },
  { id: "3m", label: "3 个月" }, { id: "1y", label: "1 年" }, { id: "3y", label: "3 年" }
] as const;
export type Horizon = (typeof HORIZONS)[number]["id"];
export interface DateWindow { start: string; end: string }

export function includeNodeAncestors<T extends { id: string; parent_id: string | null }>(matched: T[], all: T[]): T[] {
  const byId = new Map(all.map((node) => [node.id, node]));
  const included = new Set<string>();
  for (const node of matched) {
    let current: T | undefined = node;
    while (current && !included.has(current.id)) {
      included.add(current.id);
      current = current.parent_id ? byId.get(current.parent_id) : undefined;
    }
  }
  return all.filter((node) => included.has(node.id));
}

export function observationWindow(start: string, horizon: Horizon): DateWindow {
  const date = parseLocalDate(start);
  if (horizon === "7d") return { start, end: toLocalDateKey(addDays(date, 6)) };
  const months = { "1m": 1, "3m": 3, "1y": 12, "3y": 36 }[horizon];
  const destination = new Date(date.getFullYear(), date.getMonth() + months, 1);
  const lastDay = new Date(destination.getFullYear(), destination.getMonth() + 1, 0).getDate();
  destination.setDate(Math.min(date.getDate(), lastDay));
  return { start, end: toLocalDateKey(addDays(destination, -1)) };
}

export function overlapsWindow(start: string | null, end: string | null, window: DateWindow): boolean {
  if (!start && !end) return true;
  const first = start ?? end!;
  const last = end ?? start!;
  return first <= window.end && last >= window.start;
}

export function nodeInWindow(node: PlanNode, window: DateWindow, reference = false): boolean {
  if (reference && node.reference_date) return node.reference_date >= window.start && node.reference_date <= window.end;
  const anchors = [node.scheduled_date, node.deadline].filter((value): value is string => Boolean(value));
  const hasRange = Boolean(node.planned_start || node.planned_end);
  return (!hasRange && !anchors.length) || (hasRange && overlapsWindow(node.planned_start, node.planned_end, window)) || anchors.some(date => date >= window.start && date <= window.end);
}

/** Undated backlog is not a promise to do everything this week. */
export function partitionFocusNodes(nodes: PlanNode[], today: string, window: DateWindow) {
  const visible = nodes.filter(node => node.node_type !== "container" && node.status !== "skipped");
  const isUndated = (node: PlanNode) => !node.planned_start && !node.planned_end && !node.scheduled_date && !node.deadline;
  const active = visible.filter(node => node.status !== "completed");
  const unscheduled = active.filter(isUndated);
  const dated = visible.filter(node => !isUndated(node) && nodeInWindow(node, window));
  const current = dated.filter(node => {
    // A fixed appointment belongs to its explicit start, not a stale legacy schedule.
    if (node.appointment_start_minute != null && validAppointment(node)) return node.planned_start === today;
    if (node.scheduled_date) return node.scheduled_date === today;
    return node.deadline === today || overlapsWindow(node.planned_start, node.planned_end, { start: today, end: today }) && Boolean(node.planned_start || node.planned_end);
  });
  return { today: current, upcoming: dated.filter(node => !current.includes(node)), unscheduled };
}

export function capacitySummary(capacityMinutes: number | null, fixedMinutes: number, bufferMinutes: number, committedMinutes: number, missingEstimates: boolean) {
  if (capacityMinutes === null || missingEstimates) return { status: "unverified" as const, remainingMinutes: null, usableMinutes: capacityMinutes === null ? null : capacityMinutes - fixedMinutes - bufferMinutes };
  const usableMinutes = capacityMinutes - fixedMinutes - bufferMinutes;
  const remainingMinutes = usableMinutes - committedMinutes;
  return { status: remainingMinutes < 0 ? "over" as const : "within" as const, remainingMinutes, usableMinutes };
}

export function formatMinutes(minutes: number | null | undefined, locale = "zh-CN"): string {
  if (minutes === null || minutes === undefined) return locale === "en" ? "Not estimated" : "未估时";
  return `${new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(minutes / 60)} ${locale === "en" ? "h" : "小时"}`;
}

export function fixedMinutesInWeek(constraints: { day_of_week: number; start_minute: number; end_minute: number; start_date: string | null; end_date: string | null; status: string }[], monday: string): number {
  let total = 0;
  for (let day = 1; day <= 7; day++) {
    const date = toLocalDateKey(addDays(parseLocalDate(monday), day - 1));
    const intervals = constraints.filter((item) => item.status === "active" && item.day_of_week === day && (!item.start_date || item.start_date <= date) && (!item.end_date || item.end_date >= date)).map((item) => [item.start_minute, item.end_minute]).sort((a, b) => a[0] - b[0]);
    let end = -1;
    for (const [start, stop] of intervals) { total += Math.max(0, stop - Math.max(start, end)); end = Math.max(end, stop); }
  }
  return total;
}

export function shortDate(value: string | null | undefined): string {
  return value ? value.slice(5).replace("-", "/") : "日期待定";
}

/** Reference placement does not change execution dates or appointment ordering. */
export function referenceAnchor(node: PlanNode) {
  return node.reference_date ?? node.planned_start ?? node.scheduled_date ?? node.deadline ?? node.planned_end;
}

/** Old snapshots may omit the time. A start never implies an end. */
export function validAppointment(node: Pick<PlanNode, "planned_start" | "planned_end" | "appointment_start_minute">): boolean {
  const minute = node.appointment_start_minute;
  if (minute == null) return true;
  if (!Number.isInteger(minute) || minute < 0 || minute >= 1440 || !node.planned_start || !/^\d{4}-\d{2}-\d{2}$/.test(node.planned_start) || (node.planned_end != null && node.planned_end !== node.planned_start)) return false;
  const [year, month, day] = node.planned_start.split("-").map(Number);
  // setUTCFullYear preserves years 0001–0099 instead of applying Date's 1900 offset.
  const date = new Date(0);
  date.setUTCFullYear(year, month - 1, day);
  return year >= 1 && date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

export function appointmentLabel(node: PlanNode, locale: string): string | null {
  if (node.appointment_start_minute == null || !validAppointment(node)) return null;
  const minute = node.appointment_start_minute;
  const time = `${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`;
  return `${node.planned_start} ${time} · ${locale === "en" ? "End time not set" : "结束时间待定"}`;
}

export function comparePlanNodes(a: PlanNode, b: PlanNode): number {
  const date = (node: PlanNode) => node.planned_start ?? node.scheduled_date ?? node.deadline ?? node.planned_end ?? "9999-12-31";
  return date(a).localeCompare(date(b)) || (a.appointment_start_minute ?? 1440) - (b.appointment_start_minute ?? 1440);
}

/** Compact display only; original titles, factual dates and paths remain intact. */
export function referenceTitle(title: string): string {
  return title
    .replace(/^(?:内部)?(?:\d{4}-)?\d{1,2}[/-]\d{1,2}[｜|：:\s]*/u, "")
    .replace(/^\d{1,2}:\d{2}\s*/u, "")
    .replace(/｜(?:不是学校截止|内部[^｜]*非通用截止)$/u, "")
    .replace(/(复盘｜)(?:\d{4}-)?\d{1,2}[/-]\d{1,2}[：:]\s*/u, "$1")
    .trim() || title;
}

export function hasUnknownAppointmentDuration(nodes: PlanNode[], window: DateWindow): boolean {
  return nodes.some(node => node.node_type !== "container" && !["completed", "skipped"].includes(node.status) && (
    (node.metadata_warning && overlapsWindow(node.planned_start ?? node.scheduled_date ?? node.deadline, node.planned_end ?? node.scheduled_date ?? node.deadline, window)) ||
    (node.appointment_start_minute != null && validAppointment(node) && node.planned_start! >= window.start && node.planned_start! <= window.end)
  ));
}
