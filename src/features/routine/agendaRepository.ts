import { getDatabase } from "../../infrastructure/database/client";
import type { RoutineEvent } from "./agendaService";

const COLUMNS = "id, title, scheduled_date AS scheduledDate, start_minute AS startMinute, end_minute AS endMinute, status, updated_at AS updatedAt, duration_minutes AS durationMinutes";
export const agendaRepository = {
  async listPending(): Promise<RoutineEvent[]> {
    return (await getDatabase()).select(`SELECT ${COLUMNS} FROM agenda_items WHERE status = 'pending' ORDER BY created_at, id`);
  },
  async listRange(start: string, end: string): Promise<RoutineEvent[]> {
    return (await getDatabase()).select(`SELECT ${COLUMNS} FROM agenda_items WHERE status = 'scheduled' AND scheduled_date BETWEEN $1 AND $2 ORDER BY scheduled_date, start_minute, id`, [start, end]);
  },
  async create(id: string, title: string, date: string | null, start: number | null, end: number | null, stamp: string, duration: number | null = null): Promise<void> {
    await (await getDatabase()).execute("INSERT INTO agenda_items (id, title, scheduled_date, start_minute, end_minute, status, created_at, updated_at, duration_minutes) VALUES ($1,$2,$3,$4,$5,$6,$7,$7,$8)", [id, title, date, start, end, date ? "scheduled" : "pending", stamp, duration]);
  },
  async schedule(id: string, date: string, start: number | null, end: number | null, stamp: string, expected: string, duration: number | null = null): Promise<number> {
    return (await (await getDatabase()).execute("UPDATE agenda_items SET scheduled_date=$1, start_minute=$2, end_minute=$3, updated_at=$4, status='scheduled', duration_minutes=$7 WHERE id=$5 AND updated_at=$6 AND status='pending'", [date, start, end, stamp, id, expected, duration])).rowsAffected;
  },
  async update(id: string, title: string, date: string, start: number | null, end: number | null, stamp: string, expected: string, duration: number | null = null): Promise<number> {
    return (await (await getDatabase()).execute("UPDATE agenda_items SET title=$1, scheduled_date=$2, start_minute=$3, end_minute=$4, updated_at=$5, duration_minutes=$8 WHERE id=$6 AND updated_at=$7 AND status='scheduled'", [title, date, start, end, stamp, id, expected, duration])).rowsAffected;
  },
  async cancel(id: string, stamp: string, expected: string): Promise<number> {
    return (await (await getDatabase()).execute("UPDATE agenda_items SET status='cancelled', updated_at=$1 WHERE id=$2 AND updated_at=$3 AND status!='cancelled'", [stamp, id, expected])).rowsAffected;
  },
  async checkIn(date: string, stamp: string): Promise<void> {
    await (await getDatabase()).execute("INSERT OR IGNORE INTO routine_checkins (scheduled_date, recorded_at) VALUES ($1,$2)", [date, stamp]);
  },
  async getCheckin(date: string): Promise<string | null> {
    const rows = await (await getDatabase()).select<{ recorded_at: string }[]>("SELECT recorded_at FROM routine_checkins WHERE scheduled_date=$1", [date]);
    return rows[0]?.recorded_at ?? null;
  }
};
