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
  const dates: string[] = [];
  const startMs = Date.parse(`${rangeStart}T00:00:00Z`);
  const endMs = Date.parse(`${rangeEnd}T00:00:00Z`);
  const anchorMs = Date.parse(`${config.startDate}T00:00:00Z`);
  let occurrenceNumber = 0;
  for (let time = anchorMs; time <= endMs; time += 86_400_000) {
    const date = new Date(time);
    const weekday = date.getUTCDay() === 0 ? 7 : date.getUTCDay();
    const intervalDays = Math.floor((time - anchorMs) / 86_400_000);
    const matches =
      config.kind === "weekly"
        ? weekday === config.value
        : config.kind === "monthly"
          ? date.getUTCDate() === config.value
          : intervalDays % config.value === 0;
    if (!matches) continue;
    occurrenceNumber += 1;
    const civilDate = date.toISOString().slice(0, 10);
    if (config.count && occurrenceNumber > config.count) break;
    if (config.endDate && civilDate > config.endDate) break;
    if (time >= startMs) dates.push(civilDate);
  }
  return dates;
}
