import { parseLocalDate, todayKey } from "../../shared/dates";

export function agendaLocation(fallback = todayKey()): { date: string; eventId: string } {
  const query = new URLSearchParams(window.location.hash.split("?")[1]);
  const candidate = query.get("date");
  let date = fallback;
  if (candidate) {
    try { const parsed = parseLocalDate(candidate); if (parsed.getFullYear() >= 1900 && parsed.getFullYear() <= 9998) date = candidate; }
    catch { /* Invalid links retain the current date. */ }
  }
  return { date, eventId: query.get("event") ?? "" };
}

export function agendaLink(page: "weekly" | "calendar", date: string, eventId?: string): string {
  const query = new URLSearchParams({ date });
  if (eventId) query.set("event", eventId);
  return `#/${page}?${query.toString()}`;
}
