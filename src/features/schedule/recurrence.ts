import type { RecurrenceKind } from "../projects/domain";

export interface RecurrenceConfig {
  projectId: string;
  kind: RecurrenceKind;
  value: number;
  startDate: string;
  endDate?: string | null;
  count?: number | null;
}

export function recurringDates(
  config: RecurrenceConfig,
  rangeStart: string,
  rangeEnd: string
): string[] {
  const { kind, value } = config;
  if (!Number.isInteger(value) || value < 1
    || (kind === "weekly" && value > 7) || (kind === "monthly" && value > 31)) return [];
  const dates: string[] = [];
  const startMs = Date.parse(`${rangeStart}T00:00:00Z`);
  const endMs = Date.parse(`${rangeEnd}T00:00:00Z`);
  const anchorMs = Date.parse(`${config.startDate}T00:00:00Z`);
  const date = new Date(anchorMs);
  const year = date.getUTCFullYear();
  let month = date.getUTCMonth();
  if (kind === "monthly") date.setUTCDate(value);
  if (kind === "weekly") date.setUTCDate(date.getUTCDate() + (value + 7 - date.getUTCDay()) % 7);
  const stepMs = (kind === "weekly" ? 7 : value) * 86_400_000;
  let occurrenceNumber = 0;
  while (date.getTime() <= endMs) {
    // Missing dates roll into the next month. Skip them without advancing
    // the count, and always compute the next month from the original anchor.
    if (date.getTime() >= anchorMs && (kind !== "monthly" || date.getUTCDate() === value)) {
      occurrenceNumber++;
      if (config.count && occurrenceNumber > config.count) break;
      const civilDate = date.toISOString().slice(0, 10);
      if (config.endDate && civilDate > config.endDate) break;
      if (date.getTime() >= startMs) dates.push(civilDate);
    }
    if (kind === "monthly") date.setUTCFullYear(year, ++month, value);
    else date.setTime(date.getTime() + stepMs);
  }
  return dates;
}
