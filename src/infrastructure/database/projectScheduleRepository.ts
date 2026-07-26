import type {
  ProjectSchedule,
  ScheduleDraft,
  ScheduleUpdateDraft
} from "../../features/schedule/domain";
import { AppError } from "../../shared/errors";
import { getDatabase } from "./client";

interface ScheduleRow {
  id: string;
  project_id: string;
  project_name: string;
  project_color: string;
  scheduled_date: string;
  start_progress: number;
  target_progress: number;
  actual_progress: number | null;
  actual_submitted_at: string | null;
  note: string;
  status: ProjectSchedule["status"];
  created_at: string;
  updated_at: string;
}

const SELECT = `
  SELECT s.id, s.project_id, p.name AS project_name, p.color AS project_color,
         s.scheduled_date, s.start_progress, s.target_progress,
         s.actual_progress, s.actual_submitted_at, s.note, s.status,
         s.created_at, s.updated_at
  FROM project_schedules s
  JOIN projects p ON p.id = s.project_id
`;

function mapSchedule(row: ScheduleRow): ProjectSchedule {
  return {
    id: row.id,
    projectId: row.project_id,
    projectName: row.project_name,
    projectColor: row.project_color,
    scheduledDate: row.scheduled_date,
    startProgress: Number(row.start_progress),
    targetProgress: Number(row.target_progress),
    actualProgress: row.actual_progress === null ? null : Number(row.actual_progress),
    actualSubmittedAt: row.actual_submitted_at,
    note: row.note,
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

export const projectScheduleRepository = {
  async listRange(startDate: string, endDate: string): Promise<ProjectSchedule[]> {
    try {
      const db = await getDatabase();
      const rows = await db.select<ScheduleRow[]>(
        `${SELECT}
         WHERE s.scheduled_date BETWEEN $1 AND $2 AND s.status != 'cancelled'
           AND p.archived_at IS NULL
         ORDER BY s.scheduled_date ASC, p.name ASC`,
        [startDate, endDate]
      );
      return rows.map(mapSchedule);
    } catch (error) {
      throw new AppError("无法读取日历安排。", error);
    }
  },

  async listToday(date: string): Promise<ProjectSchedule[]> {
    return this.listRange(date, date);
  },

  async get(id: string): Promise<ProjectSchedule | null> {
    try {
      const db = await getDatabase();
      const rows = await db.select<ScheduleRow[]>(`${SELECT} WHERE s.id = $1`, [id]);
      return rows[0] ? mapSchedule(rows[0]) : null;
    } catch (error) {
      throw new AppError("无法读取安排详情。", error);
    }
  },

  async findByProjectDate(projectId: string, date: string): Promise<ProjectSchedule | null> {
    try {
      const db = await getDatabase();
      const rows = await db.select<ScheduleRow[]>(
        `${SELECT} WHERE s.project_id = $1 AND s.scheduled_date = $2`,
        [projectId, date]
      );
      return rows[0] ? mapSchedule(rows[0]) : null;
    } catch (error) {
      throw new AppError("无法检查已有安排。", error);
    }
  },

  async create(input: ScheduleDraft): Promise<string> {
    try {
      const db = await getDatabase();
      const id = crypto.randomUUID();
      const timestamp = new Date().toISOString();
      await db.execute(
        `INSERT INTO project_schedules
           (id, project_id, scheduled_date, start_progress, target_progress,
            note, status, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, 'planned', $7, $7)`,
        [
          id,
          input.projectId,
          input.scheduledDate,
          input.startProgress,
          input.targetProgress,
          input.note,
          timestamp
        ]
      );
      return id;
    } catch (error) {
      throw new AppError("创建项目安排失败。", error);
    }
  },

  async update(id: string, input: ScheduleUpdateDraft): Promise<void> {
    try {
      const db = await getDatabase();
      const result = await db.execute(
        `UPDATE project_schedules
         SET start_progress = $1, target_progress = $2, note = $3,
             updated_at = $4
         WHERE id = $5 AND status = 'planned'`,
        [input.startProgress, input.targetProgress, input.note, new Date().toISOString(), id]
      );
      if (result.rowsAffected !== 1) throw new Error("planned schedule not found");
    } catch (error) {
      throw new AppError("更新项目安排失败。", error);
    }
  },

  async submitActual(id: string, progress: number): Promise<void> {
    try {
      const db = await getDatabase();
      const timestamp = new Date().toISOString();
      const result = await db.execute(
        `UPDATE project_schedules
         SET actual_progress = $1, actual_submitted_at = $2,
             status = 'submitted', updated_at = $2
         WHERE id = $3 AND status != 'cancelled'
           AND scheduled_date <= date('now', 'localtime')`,
        [progress, timestamp, id]
      );
      if (result.rowsAffected !== 1) throw new Error("schedule cannot be submitted");
    } catch (error) {
      throw new AppError("提交实际进度失败。请确认安排日期不是未来日期。", error);
    }
  },

  async cancel(id: string): Promise<void> {
    try {
      const db = await getDatabase();
      const timestamp = new Date().toISOString();
      const result = await db.execute(
        `UPDATE project_schedules
         SET status = 'cancelled', actual_progress = NULL,
             actual_submitted_at = NULL, updated_at = $1
         WHERE id = $2 AND status != 'cancelled'`,
        [timestamp, id]
      );
      if (result.rowsAffected !== 1) throw new Error("schedule not found");
    } catch (error) {
      throw new AppError("取消项目安排失败。", error);
    }
  },

  async reactivate(id: string, input: ScheduleUpdateDraft): Promise<void> {
    try {
      const db = await getDatabase();
      const result = await db.execute(
        `UPDATE project_schedules
         SET start_progress = $1, target_progress = $2, note = $3,
             status = 'planned', updated_at = $4
         WHERE id = $5 AND status = 'cancelled'`,
        [input.startProgress, input.targetProgress, input.note, new Date().toISOString(), id]
      );
      if (result.rowsAffected !== 1) throw new Error("cancelled schedule not found");
    } catch (error) {
      throw new AppError("恢复项目安排失败。", error);
    }
  }
};
