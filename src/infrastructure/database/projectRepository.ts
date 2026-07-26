import type { Project, ProjectDraft } from "../../features/projects/domain";
import { AppError } from "../../shared/errors";
import { getDatabase } from "./client";

interface ProjectRow {
  id: string;
  name: string;
  description: string;
  current_progress: number;
  status: Project["status"];
  color: Project["color"];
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
    status: row.status,
    color: row.color,
    archivedAt: row.archived_at,
    nextScheduleDate: row.next_schedule_date,
    nextTargetProgress:
      row.next_target_progress === null ? null : Number(row.next_target_progress),
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

const PROJECT_QUERY = `
  SELECT p.id, p.name, p.description, p.current_progress, p.status, p.color,
         p.archived_at, p.created_at, p.updated_at,
         (
           SELECT scheduled_date FROM project_schedules s
           WHERE s.project_id = p.id AND s.status = 'planned'
             AND s.scheduled_date >= date('now', 'localtime')
           ORDER BY s.scheduled_date ASC LIMIT 1
         ) AS next_schedule_date,
         (
           SELECT target_progress FROM project_schedules s
           WHERE s.project_id = p.id AND s.status = 'planned'
             AND s.scheduled_date >= date('now', 'localtime')
           ORDER BY s.scheduled_date ASC LIMIT 1
         ) AS next_target_progress
  FROM projects p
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
    try {
      const db = await getDatabase();
      const id = crypto.randomUUID();
      const timestamp = new Date().toISOString();
      await db.execute(
        `INSERT INTO projects
           (id, name, description, status, color, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $6)`,
        [id, input.name, input.description, input.status, input.color, timestamp]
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
             updated_at = $5
         WHERE id = $6 AND archived_at IS NULL`,
        [input.name, input.description, input.status, input.color, new Date().toISOString(), id]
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
  }
};
