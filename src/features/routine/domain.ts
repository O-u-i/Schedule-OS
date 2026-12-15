export interface RoutineEvent {
  id: string;
  title: string;
  scheduledDate: string | null;
  startMinute: number | null;
  endMinute: number | null;
  durationMinutes?: number | null;
  status: "pending" | "scheduled" | "cancelled";
  updatedAt: string;
}
