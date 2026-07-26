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
  if (!DATE_PATTERN.test(value)) {
    throw new Error("日期格式无效");
  }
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

export function startOfWeek(date: Date): Date {
  const result = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const weekday = result.getDay();
  result.setDate(result.getDate() - (weekday === 0 ? 6 : weekday - 1));
  return result;
}

export function addDays(date: Date, amount: number): Date {
  const result = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  result.setDate(result.getDate() + amount);
  return result;
}

export function weekRange(anchor: Date): { start: string; end: string; days: string[] } {
  const monday = startOfWeek(anchor);
  const days = Array.from({ length: 7 }, (_, index) =>
    toLocalDateKey(addDays(monday, index))
  );
  return { start: days[0], end: days[6], days };
}

export function formatChineseDate(value: string, withYear = false): string {
  const date = parseLocalDate(value);
  return new Intl.DateTimeFormat("zh-CN", {
    year: withYear ? "numeric" : undefined,
    month: "long",
    day: "numeric",
    weekday: "short"
  }).format(date);
}

export function formatWeekCaption(start: string, end: string): string {
  return `${formatChineseDate(start, true)} — ${formatChineseDate(end, true)}`;
}

