import { AppError } from "../../shared/errors";
import { getDatabase } from "./client";

export interface ProgressHistoryEntry {
  id: string;
  scheduleId: string;
  scheduledDate: string;
  progress: number;
  recordedAt: string;
}

interface HistoryRow {
  id: string;
  schedule_id: string;
  scheduled_date: string;
  progress: number;
  recorded_at: string;
}

export const progressHistoryRepository = {
  async listForProject(projectId: string): Promise<ProgressHistoryEntry[]> {
    try {
      const db = await getDatabase();
      const rows = await db.select<HistoryRow[]>(
        `SELECT h.id, h.schedule_id, s.scheduled_date, h.progress, h.recorded_at
         FROM project_progress_history h
         JOIN project_schedules s ON s.id = h.schedule_id
         WHERE h.project_id = $1
         ORDER BY h.recorded_at DESC`,
        [projectId]
      );
      return rows.map((row) => ({
        id: row.id,
        scheduleId: row.schedule_id,
        scheduledDate: row.scheduled_date,
        progress: Number(row.progress),
        recordedAt: row.recorded_at
      }));
    } catch (error) {
      throw new AppError("无法读取项目进度历史。", error);
    }
  }
};
