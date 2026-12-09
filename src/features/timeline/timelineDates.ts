import { useEffect, useState } from "react";

const DAY_MS = 24 * 60 * 60 * 1000;
// Timeline days are Singapore civil dates, independent of the device time zone.
const SINGAPORE_OFFSET_MS = 8 * 60 * 60 * 1000;

function singaporeDay(now: number) {
  return new Date(now + SINGAPORE_OFFSET_MS).toISOString().slice(0, 10);
}

export function useTimelineDay(enabled = true) {
  const [day, setDay] = useState(() => singaporeDay(Date.now()));
  useEffect(() => {
    if (!enabled) return;
    let timer: number | undefined;
    const refresh = () => {
      const now = Date.now();
      setDay(singaporeDay(now));
      window.clearTimeout(timer);
      const localTime = now + SINGAPORE_OFFSET_MS;
      const nextMidnight = (Math.floor(localTime / DAY_MS) + 1) * DAY_MS;
      timer = window.setTimeout(refresh, nextMidnight - localTime);
    };
    refresh();
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [enabled]);
  return day;
}

export function isTimelineDate(value: string | null | undefined): value is string {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function inclusiveLastDay(start: string | null | undefined, end: string | null | undefined) {
  if ((start != null && !isTimelineDate(start)) || (end != null && !isTimelineDate(end))) return null;
  if (start && end && end < start) return null;
  return end ?? start ?? null;
}
