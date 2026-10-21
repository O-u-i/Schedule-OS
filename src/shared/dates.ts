const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export function toLocalDateKey(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function todayKey(): string {
  return toLocalDateKey(new Date());
}

export function parseLocalDate(value: string): Date {
  if (!DATE_PATTERN.test(value)) throw new Error("日期格式无效");
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(year, month - 1, day);
  if (
    date.getFullYear() !== year ||
    date.getMonth() !== month - 1 ||
    date.getDate() !== day
  ) {
    throw new Error("日期不存在");
  }
  return date;
}

export function addDays(date: Date, amount: number): Date {
  const result = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  result.setDate(result.getDate() + amount);
  return result;
}

export function startOfWeek(date: Date): Date {
  const result = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const weekday = result.getDay();
  result.setDate(result.getDate() - (weekday === 0 ? 6 : weekday - 1));
  return result;
}

export function weekRange(anchor: Date): { start: string; end: string; days: string[] } {
  const monday = startOfWeek(anchor);
  const days = Array.from({ length: 7 }, (_, index) =>
    toLocalDateKey(addDays(monday, index))
  );
  return { start: days[0], end: days[6], days };
}

export interface MonthGrid {
  start: string;
  end: string;
  days: string[];
  monthKey: string;
  title: string;
}

export function monthGrid(anchor: Date, locale = "zh-CN"): MonthGrid {
  const monthStart = new Date(anchor.getFullYear(), anchor.getMonth(), 1);
  const gridStart = startOfWeek(monthStart);
  const days = Array.from({ length: 42 }, (_, index) =>
    toLocalDateKey(addDays(gridStart, index))
  );
  return {
    start: days[0],
    end: days[41],
    days,
    monthKey: `${anchor.getFullYear()}-${String(anchor.getMonth() + 1).padStart(2, "0")}`,
    title: new Intl.DateTimeFormat(locale, {
      year: "numeric",
      month: "long"
    }).format(anchor)
  };
}

export function shiftMonth(anchor: Date, amount: number): Date {
  return new Date(anchor.getFullYear(), anchor.getMonth() + amount, 1);
}

export function formatChineseDate(value: string, withYear = false, locale = "zh-CN"): string {
  return new Intl.DateTimeFormat(locale, {
    year: withYear ? "numeric" : undefined,
    month: "long",
    day: "numeric",
    weekday: "short"
  }).format(parseLocalDate(value));
}

export function formatDateTime(value: string, locale = "zh-CN"): string {
  return new Intl.DateTimeFormat(locale, {
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit"
  }).format(new Date(value));
}

export function formatWeekCaption(start: string, end: string, locale = "zh-CN"): string {
  return `${formatChineseDate(start, true, locale)} – ${formatChineseDate(end, true, locale)}`;
}
