import type { Project, ProjectDraft } from "../../features/projects/domain";
import { AppError } from "../../shared/errors";
import { getDatabase } from "./client";

interface ProjectRow {
  id: string;
  name: string;
  description: string;
  current_progress: number;
  progress_mode: Project["progressMode"];
  progress_source: Project["progressSource"];
  legacy_progress: number;
  status: Project["status"];
  color: Project["color"];
  custom_color: string;
  project_type: Project["projectType"];
  recurrence_kind: Project["recurrenceKind"];
  recurrence_value: number | null;
  recurrence_start_date: string | null;
  recurrence_end_date: string | null;
  recurrence_count: number | null;
  recurrence_tracking_mode: Project["recurrenceTrackingMode"];
  scheduled_days: number;
  submitted_days: number;
  average_actual_increase: number | null;
  average_target_variance: number | null;
  archived_at: string | null;
  next_schedule_date: string | null;
  next_target_progress: number | null;
  created_at: string;
  updated_at: string;
}

function mapProject(row: ProjectRow): Project {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    currentProgress: Number(row.current_progress),
    progressMode: row.progress_mode,
    progressSource: row.progress_source,
    legacyProgress: Number(row.legacy_progress),
    status: row.status,
    color: row.color,
    customColor: row.custom_color,
    projectType: row.project_type,
    recurrenceKind: row.recurrence_kind,
    recurrenceValue: row.recurrence_value === null ? null : Number(row.recurrence_value),
    recurrenceStartDate: row.recurrence_start_date,
    recurrenceEndDate: row.recurrence_end_date,
    recurrenceCount: row.recurrence_count === null ? null : Number(row.recurrence_count),
    recurrenceTrackingMode: row.recurrence_tracking_mode,
    scheduledDays: Number(row.scheduled_days),
    submittedDays: Number(row.submitted_days),
    averageActualIncrease: row.average_actual_increase === null ? null : Number(row.average_actual_increase),
    averageTargetVariance: row.average_target_variance === null ? null : Number(row.average_target_variance),
    archivedAt: row.archived_at,
    nextScheduleDate: row.next_schedule_date,
    nextTargetProgress:
      row.next_target_progress === null ? null : Number(row.next_target_progress),
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

const PROJECT_QUERY = `
  SELECT p.id, p.name, p.description, p.current_progress,
         p.progress_mode, p.progress_source, p.legacy_progress, p.status, p.color,
         p.custom_color, p.project_type, p.recurrence_kind, p.recurrence_value,
         p.recurrence_start_date,
         p.recurrence_end_date, p.recurrence_count, p.recurrence_tracking_mode,
         p.archived_at, p.created_at, p.updated_at,
         COALESCE(stats.scheduled_days, 0) AS scheduled_days,
         COALESCE(stats.submitted_days, 0) AS submitted_days,
         stats.average_actual_increase,
         stats.average_target_variance,
         (
           SELECT scheduled_date FROM project_schedules s
           WHERE s.project_id = p.id AND s.status = 'planned'
             AND s.scheduled_date >= date('now', 'localtime')
           ORDER BY s.scheduled_date ASC LIMIT 1
         ) AS next_schedule_date,
         (
           SELECT json_array_length(target_node_ids) FROM project_schedules s
           WHERE s.project_id = p.id AND s.status = 'planned'
             AND s.scheduled_date >= date('now', 'localtime')
           ORDER BY s.scheduled_date ASC LIMIT 1
         ) AS next_target_progress
  FROM projects p
  LEFT JOIN (
    SELECT project_id,
           SUM(CASE WHEN status != 'cancelled' THEN 1 ELSE 0 END) AS scheduled_days,
           SUM(CASE WHEN status = 'submitted' THEN 1 ELSE 0 END) AS submitted_days,
           ROUND(AVG(CASE WHEN status = 'submitted'
                     THEN json_array_length(actual_node_ids) END), 1) AS average_actual_increase,
           ROUND(AVG(CASE WHEN status = 'submitted'
                     THEN json_array_length(actual_node_ids) - json_array_length(target_node_ids) END), 1) AS average_target_variance
    FROM project_schedules
    GROUP BY project_id
  ) stats ON stats.project_id = p.id
`;

export const projectRepository = {
  async list(): Promise<Project[]> {
    try {
      const db = await getDatabase();
      const rows = await db.select<ProjectRow[]>(
        `${PROJECT_QUERY}
         WHERE p.archived_at IS NULL
         ORDER BY
           CASE p.status WHEN 'active' THEN 0 WHEN 'paused' THEN 1 ELSE 2 END,
           p.updated_at DESC, p.name ASC`
      );
      return rows.map(mapProject);
    } catch (error) {
      throw new AppError("无法读取项目。", error);
    }
  },

  async get(id: string): Promise<Project | null> {
    try {
      const db = await getDatabase();
      const rows = await db.select<ProjectRow[]>(
        `${PROJECT_QUERY} WHERE p.id = $1 AND p.archived_at IS NULL`,
        [id]
      );
      return rows[0] ? mapProject(rows[0]) : null;
    } catch (error) {
      throw new AppError("无法读取项目详情。", error);
    }
  },

  async create(input: ProjectDraft): Promise<string> {
    const db = await getDatabase();
    const id = crypto.randomUUID();
    const timestamp = new Date().toISOString();
    try {
      await db.execute(
        `INSERT INTO projects
           (id, name, description, status, color, custom_color, project_type,
            recurrence_kind, recurrence_value, recurrence_start_date,
            recurrence_end_date, recurrence_count, recurrence_tracking_mode,
            created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $14)`,
        [
          id, input.name, input.description, input.status, input.color,
          input.customColor, input.projectType, input.recurrenceKind,
          input.recurrenceValue, input.recurrenceStartDate, input.recurrenceEndDate,
          input.recurrenceCount, input.recurrenceTrackingMode, timestamp
        ]
      );
      return id;
    } catch (error) {
      throw new AppError("创建项目失败。", error);
    }
  },

  async update(id: string, input: ProjectDraft): Promise<void> {
    try {
      const db = await getDatabase();
      const result = await db.execute(
        `UPDATE projects
         SET name = $1, description = $2, status = $3, color = $4,
             custom_color = $5, project_type = $6, recurrence_kind = $7,
             recurrence_value = $8, recurrence_start_date = $9,
             recurrence_end_date = $10, recurrence_count = $11,
             recurrence_tracking_mode = $12, updated_at = $13
         WHERE id = $14 AND archived_at IS NULL`,
        [
          input.name, input.description, input.status, input.color, input.customColor,
          input.projectType, input.recurrenceKind, input.recurrenceValue,
          input.recurrenceStartDate, input.recurrenceEndDate, input.recurrenceCount,
          input.recurrenceTrackingMode, new Date().toISOString(), id
        ]
      );
      if (result.rowsAffected !== 1) throw new Error("project not found");
    } catch (error) {
      throw new AppError("更新项目失败。", error);
    }
  },

  async archive(id: string): Promise<void> {
    try {
      const db = await getDatabase();
      const timestamp = new Date().toISOString();
      const result = await db.execute(
        `UPDATE projects SET archived_at = $1, updated_at = $1
         WHERE id = $2 AND archived_at IS NULL`,
        [timestamp, id]
      );
      if (result.rowsAffected !== 1) throw new Error("project not found");
    } catch (error) {
      throw new AppError("归档项目失败。", error);
    }
  },

  async listArchived(): Promise<Project[]> {
    try {
      const db = await getDatabase();
      const rows = await db.select<ProjectRow[]>(
        `${PROJECT_QUERY} WHERE p.archived_at IS NOT NULL
         ORDER BY p.archived_at DESC`
      );
      return rows.map(mapProject);
    } catch (error) {
      throw new AppError("无法读取已归档项目。", error);
    }
  },

  async restore(id: string): Promise<void> {
    try {
      const db = await getDatabase();
      const result = await db.execute(
        `UPDATE projects SET archived_at = NULL, updated_at = $1
         WHERE id = $2 AND archived_at IS NOT NULL`,
        [new Date().toISOString(), id]
      );
      if (result.rowsAffected !== 1) throw new Error("archived project not found");
    } catch (error) {
      throw new AppError("恢复项目失败。", error);
    }
  },

  async setProgressMode(id: string, mode: Project["progressMode"]): Promise<void> {
    try {
      const db = await getDatabase();
      const timestamp = new Date().toISOString();
      const result = await db.execute(
        `UPDATE projects SET progress_mode = $1, updated_at = $2
         WHERE id = $3 AND archived_at IS NULL`,
        [mode, timestamp, id]
      );
      if (result.rowsAffected !== 1) throw new Error("project not found");
      await db.execute(
        `UPDATE work_nodes SET weight = weight, updated_at = $1
         WHERE id = (
           SELECT n.id FROM work_nodes n JOIN work_trees t ON t.id = n.tree_id
           WHERE t.project_id = $2 LIMIT 1
         )`,
        [timestamp, id]
      );
    } catch (error) {
      throw new AppError("更新进度模式失败。", error);
    }
  }
};
