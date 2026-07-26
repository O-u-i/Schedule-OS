import type { Project, ProjectDraft } from "../../features/projects/domain";
import { AppError } from "../../shared/errors";
import { getDatabase } from "./client";

interface ProjectRow {
  id: string;
  name: string;
  description: string;
  progress: number;
  task_count: number;
  completed_count: number;
  created_at: string;
  updated_at: string;
}

function mapProject(row: ProjectRow): Project {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    progress: Number(row.progress),
    taskCount: Number(row.task_count),
    completedCount: Number(row.completed_count),
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

const PROJECT_QUERY = `
  SELECT p.id, p.name, p.description, p.created_at, p.updated_at,
         COALESCE(ROUND(AVG(t.progress)), 0) AS progress,
         COUNT(t.id) AS task_count,
         COALESCE(SUM(CASE WHEN t.status = 'completed' THEN 1 ELSE 0 END), 0)
           AS completed_count
  FROM projects p
  LEFT JOIN tasks t ON t.project_id = p.id
`;

export const projectRepository = {
  async list(): Promise<Project[]> {
    try {
      const db = await getDatabase();
      const rows = await db.select<ProjectRow[]>(
        `${PROJECT_QUERY}
         GROUP BY p.id
         ORDER BY p.updated_at DESC, p.name ASC`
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
        `${PROJECT_QUERY}
         WHERE p.id = $1
         GROUP BY p.id`,
        [id]
      );
      return rows[0] ? mapProject(rows[0]) : null;
    } catch (error) {
      throw new AppError("无法读取项目详情。", error);
    }
  },

  async create(input: ProjectDraft): Promise<void> {
    try {
      const db = await getDatabase();
      const timestamp = new Date().toISOString();
      await db.execute(
        `INSERT INTO projects (id, name, description, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $4)`,
        [crypto.randomUUID(), input.name, input.description, timestamp]
      );
    } catch (error) {
      throw new AppError("创建项目失败。", error);
    }
  },

  async update(id: string, input: ProjectDraft): Promise<void> {
    try {
      const db = await getDatabase();
      const result = await db.execute(
        `UPDATE projects
         SET name = $1, description = $2, updated_at = $3
         WHERE id = $4`,
        [input.name, input.description, new Date().toISOString(), id]
      );
      if (result.rowsAffected !== 1) throw new Error("project not found");
    } catch (error) {
      throw new AppError("更新项目失败。", error);
    }
  },

  async delete(id: string): Promise<void> {
    try {
      const db = await getDatabase();
      await db.execute("DELETE FROM projects WHERE id = $1", [id]);
    } catch (error) {
      throw new AppError("删除项目失败。", error);
    }
  }
};

