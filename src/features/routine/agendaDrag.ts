import type { RoutineEvent } from "./agendaService";

export const AGENDA_DRAG_TYPE = "application/x-scheduleos-agenda";

export function writeAgendaDrag(dataTransfer: DataTransfer, item: RoutineEvent): void {
  const value = JSON.stringify(item);
  dataTransfer.setData(AGENDA_DRAG_TYPE, value);
  dataTransfer.setData("text/plain", value);
  dataTransfer.effectAllowed = "move";
}

export function hasAgendaDragType(types: DataTransfer["types"]): boolean {
  return Array.from(types).some(type => type === AGENDA_DRAG_TYPE || type === "text/plain");
}

export function readAgendaDrag(dataTransfer: DataTransfer): RoutineEvent | null {
  const raw = dataTransfer.getData(AGENDA_DRAG_TYPE) || dataTransfer.getData("text/plain");
  if (!raw) return null;
  try {
    const value: unknown = JSON.parse(raw);
    if (!value || typeof value !== "object") return null;
    const item = value as Partial<RoutineEvent>;
    if (typeof item.id !== "string" || typeof item.title !== "string" || typeof item.updatedAt !== "string") return null;
    if (item.status !== "pending" && item.status !== "scheduled") return null;
    if (item.scheduledDate !== null && typeof item.scheduledDate !== "string") return null;
    if (item.startMinute !== null && !Number.isInteger(item.startMinute)) return null;
    if (item.endMinute !== null && !Number.isInteger(item.endMinute)) return null;
    return item as RoutineEvent;
  } catch { return null; }
}
