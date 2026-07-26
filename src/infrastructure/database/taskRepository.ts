import { AppError } from "../../shared/errors";
import type { Task, TaskInput, TaskStatus } from "../../features/tasks/domain";
import { getDatabase } from "./client";

interface TaskRow {
  id: string;
  title: string;
  description: string;
  task_date: string;
  start_time: string | null;
  end_time: string | null;
  status: TaskStatus;
  progress: number;
  project_id: string | null;
  project_name: string | null;
  created_at: string;
  updated_at: string;
}

function mapTask(row: TaskRow): Task {
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    taskDate: row.task_date,
    startTime: row.start_time,
    endTime: row.end_time,
    status: row.status,
    progress: row.progress,
    projectId: row.project_id,
    projectName: row.project_name,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

const SELECT_TASKS = `
  SELECT t.*, p.name AS project_name
  FROM tasks t
  LEFT JOIN projects p ON p.id = t.project_id
`;

const ORDER_TASKS = `
  ORDER BY t.task_date ASC,
           CASE WHEN t.start_time IS NULL THEN 1 ELSE 0 END,
           t.start_time ASC,
           t.created_at ASC
`;

export const taskRepository = {
  async listTodayAndOverdue(today: string): Promise<Task[]> {
    try {
      const db = await getDatabase();
      const rows = await db.select<TaskRow[]>(
        `${SELECT_TASKS}
         WHERE t.task_date = $1 OR (t.task_date < $1 AND t.status <> 'completed')
         ${ORDER_TASKS}`,
        [today]
      );
      return rows.map(mapTask);
    } catch (error) {
      throw new AppError("无法读取今日任务。", error);
    }
  },

  async listBetween(start: string, end: string): Promise<Task[]> {
    try {
      const db = await getDatabase();
      const rows = await db.select<TaskRow[]>(
        `${SELECT_TASKS}
         WHERE t.task_date BETWEEN $1 AND $2
         ${ORDER_TASKS}`,
        [start, end]
      );
      return rows.map(mapTask);
    } catch (error) {
      throw new AppError("无法读取本周任务。", error);
    }
  },

  async listByProject(projectId: string): Promise<Task[]> {
    try {
      const db = await getDatabase();
      const rows = await db.select<TaskRow[]>(
        `${SELECT_TASKS}
         WHERE t.project_id = $1
         ${ORDER_TASKS}`,
        [projectId]
      );
      return rows.map(mapTask);
    } catch (error) {
      throw new AppError("无法读取项目任务。", error);
    }
  },

  async create(input: TaskInput): Promise<Task> {
    const id = crypto.randomUUID();
    const timestamp = new Date().toISOString();
    try {
      const db = await getDatabase();
      await db.execute(
        `INSERT INTO tasks (
          id, title, description, task_date, start_time, end_time,
          status, progress, project_id, created_at, updated_at
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $10)`,
        [
          id,
          input.title,
          input.description,
          input.taskDate,
          input.startTime,
          input.endTime,
          input.status,
          input.progress,
          input.projectId,
          timestamp
        ]
      );
      return {
        id,
        ...input,
        projectName: null,
        createdAt: timestamp,
        updatedAt: timestamp
      };
    } catch (error) {
      throw new AppError("创建任务失败。", error);
    }
  },

  async update(id: string, input: TaskInput): Promise<void> {
    try {
      const db = await getDatabase();
      const result = await db.execute(
        `UPDATE tasks SET
          title = $1, description = $2, task_date = $3,
          start_time = $4, end_time = $5, status = $6,
          progress = $7, project_id = $8, updated_at = $9
         WHERE id = $10`,
        [
          input.title,
          input.description,
          input.taskDate,
          input.startTime,
          input.endTime,
          input.status,
          input.progress,
          input.projectId,
          new Date().toISOString(),
          id
        ]
      );
      if (result.rowsAffected !== 1) throw new Error("task not found");
    } catch (error) {
      throw new AppError("更新任务失败。", error);
    }
  },

  async delete(id: string): Promise<void> {
    try {
      const db = await getDatabase();
      await db.execute("DELETE FROM tasks WHERE id = $1", [id]);
    } catch (error) {
      throw new AppError("删除任务失败。", error);
    }
  }
};

