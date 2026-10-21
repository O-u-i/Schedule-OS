import type {
  CheckInResult,
  ProjectSchedule,
  ScheduleDraft,
  ScheduleNodeOption,
  ScheduleUpdateDraft
} from "../../features/schedule/domain";
import { AppError } from "../../shared/errors";
import { getDatabase } from "./client";
import { recurringDates } from "../../features/schedule/recurrence";
import { todayKey } from "../../shared/dates";

interface ScheduleRow {
  id: string;
  project_id: string;
  project_name: string;
  project_color: string;
  project_type: ProjectSchedule["projectType"];
  recurrence_tracking_mode: ProjectSchedule["recurrenceTrackingMode"];
  project_current_progress: number;
  work_node_id: string | null;
  work_node_title: string | null;
  scheduled_date: string;
  start_progress: number;
  target_progress: number;
  actual_progress: number | null;
  actual_submitted_at: string | null;
  note: string;
  status: ProjectSchedule["status"];
  is_recurring: number;
  start_node_ids: string;
  target_node_ids: string;
  actual_node_ids: string;
  actual_node_statuses: string;
  checkin_items: string;
  created_at: string;
  updated_at: string;
}

const SELECT = `
  SELECT s.id, s.project_id, p.name AS project_name, p.custom_color AS project_color,
         p.project_type, p.recurrence_tracking_mode,
         p.current_progress AS project_current_progress,
         s.work_node_id, n.title AS work_node_title,
         s.scheduled_date, s.start_progress, s.target_progress,
         s.actual_progress, s.actual_submitted_at, s.note, s.status, s.is_recurring,
         s.start_node_ids, s.target_node_ids, s.actual_node_ids,
         s.actual_node_statuses,
         COALESCE((
           SELECT json_group_array(json_object(
             'id', item.id,
             'nodeId', item.node_id,
             'nodeTitle', item.node_title,
             'result', item.result,
             'recordedAt', item.recorded_at
           ))
           FROM schedule_checkin_items item WHERE item.schedule_id = s.id
         ), '[]') AS checkin_items,
         s.created_at, s.updated_at
  FROM project_schedules s
  JOIN projects p ON p.id = s.project_id
  LEFT JOIN work_nodes n ON n.id = s.work_node_id
`;

function mapSchedule(row: ScheduleRow): ProjectSchedule {
  const parseIds = (value: string): string[] => {
    try {
      const parsed: unknown = JSON.parse(value);
      return Array.isArray(parsed)
        ? parsed.filter((item): item is string => typeof item === "string")
        : [];
    } catch {
      return [];
    }
  };
  const parseStatuses = (value: string): ProjectSchedule["actualNodeStatuses"] => {
    try {
      const parsed: unknown = JSON.parse(value);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
      return Object.fromEntries(
        Object.entries(parsed).filter(
          (entry): entry is [string, ProjectSchedule["actualNodeStatuses"][string]] =>
            typeof entry[1] === "string"
            && ["not_started", "in_progress", "completed", "blocked", "skipped"].includes(entry[1])
        )
      );
    } catch {
      return {};
    }
  };
  const parseCheckInItems = (value: string): ProjectSchedule["checkInItems"] => {
    try {
      const parsed: unknown = JSON.parse(value);
      if (!Array.isArray(parsed)) return [];
      return parsed.flatMap((item) => {
        if (!item || typeof item !== "object") return [];
        const candidate = item as Record<string, unknown>;
        if (
          typeof candidate.id !== "string"
          || typeof candidate.nodeTitle !== "string"
          || (candidate.nodeId !== null && typeof candidate.nodeId !== "string")
          || (candidate.result !== null && candidate.result !== "completed" && candidate.result !== "missed")
          || (candidate.recordedAt !== null && typeof candidate.recordedAt !== "string")
        ) return [];
        return [{
          id: candidate.id,
          nodeId: candidate.nodeId,
          nodeTitle: candidate.nodeTitle,
          result: candidate.result,
          recordedAt: candidate.recordedAt
        } as ProjectSchedule["checkInItems"][number]];
      });
    } catch {
      return [];
    }
  };
  return {
    id: row.id,
    projectId: row.project_id,
    projectName: row.project_name,
    projectColor: row.project_color,
    projectType: row.project_type,
    recurrenceTrackingMode: row.recurrence_tracking_mode,
    projectCurrentProgress: Number(row.project_current_progress),
    workNodeId: row.work_node_id,
    workNodeTitle: row.work_node_title,
    scheduledDate: row.scheduled_date,
    startProgress: Number(row.start_progress),
    targetProgress: Number(row.target_progress),
    actualProgress: row.actual_progress === null ? null : Number(row.actual_progress),
    actualSubmittedAt: row.actual_submitted_at,
    note: row.note,
    status: row.status,
    isRecurring: Boolean(row.is_recurring),
    startNodeIds: parseIds(row.start_node_ids),
    targetNodeIds: parseIds(row.target_node_ids),
    actualNodeIds: parseIds(row.actual_node_ids),
    actualNodeStatuses: parseStatuses(row.actual_node_statuses),
    checkInItems: parseCheckInItems(row.checkin_items),
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

export const projectScheduleRepository = {
  async listRange(startDate: string, endDate: string): Promise<ProjectSchedule[]> {
    try {
      const db = await getDatabase();
      const generationEnd = endDate > todayKey() ? endDate : todayKey();
      const recurring = await db.select<Array<{
        id: string;
        recurrence_kind: "weekly" | "monthly" | "interval";
        recurrence_value: number;
        recurrence_start_date: string;
        recurrence_end_date: string | null;
        recurrence_count: number | null;
      }>>(
        `SELECT id, recurrence_kind, recurrence_value, recurrence_start_date,
                recurrence_end_date, recurrence_count
         FROM projects
         WHERE project_type = 'recurring' AND status = 'active'
           AND archived_at IS NULL AND recurrence_kind IS NOT NULL
           AND recurrence_value IS NOT NULL AND recurrence_start_date IS NOT NULL
           AND recurrence_start_date <= $1`,
        [generationEnd]
      );
      const occurrences: Array<{ projectId: string; date: string }> = [];
      for (const project of recurring) {
        occurrences.push(...recurringDates({
          projectId: project.id,
          kind: project.recurrence_kind,
          value: Number(project.recurrence_value),
          startDate: project.recurrence_start_date,
          endDate: project.recurrence_end_date,
          count: project.recurrence_count === null ? null : Number(project.recurrence_count)
        }, project.recurrence_start_date, generationEnd)
          .map((date) => ({ projectId: project.id, date })));
      }
      if (occurrences.length > 0) {
        const timestamp = new Date().toISOString();
        await db.execute(
          `INSERT INTO recurring_schedule_generation_requests
             (id, occurrences_json, created_at) VALUES ($1, $2, $3)`,
          [crypto.randomUUID(), JSON.stringify(occurrences), timestamp]
        );
      }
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
            note, work_node_id, start_node_ids, target_node_ids,
            status, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'planned', $10, $10)`,
        [
          id,
          input.projectId,
          input.scheduledDate,
          input.startProgress,
          input.targetProgress,
          input.note,
          input.workNodeId ?? null,
          JSON.stringify(input.startNodeIds ?? []),
          JSON.stringify(input.targetNodeIds ?? []),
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
             start_node_ids = $4, target_node_ids = $5, updated_at = $6
         WHERE id = $7 AND status = 'planned'`,
        [
          input.startProgress, input.targetProgress, input.note,
          JSON.stringify(input.startNodeIds), JSON.stringify(input.targetNodeIds),
          new Date().toISOString(), id
        ]
      );
      if (result.rowsAffected !== 1) throw new Error("planned schedule not found");
    } catch (error) {
      throw new AppError("更新项目安排失败。", error);
    }
  },

  async submitActual(
    id: string,
    progress: number,
    actualNodeIds: string[],
    nodeStatuses: ProjectSchedule["actualNodeStatuses"]
  ): Promise<void> {
    try {
      const db = await getDatabase();
      const timestamp = new Date().toISOString();
      await db.execute(
        `INSERT INTO schedule_node_submission_requests
           (id, schedule_id, actual_node_ids, actual_progress, submitted_at, node_statuses)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [
          crypto.randomUUID(), id, JSON.stringify(actualNodeIds), progress,
          timestamp, JSON.stringify(nodeStatuses)
        ]
      );
    } catch (error) {
      throw new AppError("提交实际进度失败。请确认安排日期不是未来日期。", error);
    }
  },

  async submitCheckIns(
    id: string,
    results: Record<string, CheckInResult | null>
  ): Promise<void> {
    try {
      const db = await getDatabase();
      await db.execute(
        `INSERT INTO schedule_checkin_submission_requests
           (id, schedule_id, results_json, submitted_at)
         VALUES ($1, $2, $3, $4)`,
        [crypto.randomUUID(), id, JSON.stringify(results), new Date().toISOString()]
      );
    } catch (error) {
      throw new AppError("提交打卡结果失败。请确认安排日期不是未来日期。", error);
    }
  },

  async cancel(id: string): Promise<void> {
    try {
      const db = await getDatabase();
      const timestamp = new Date().toISOString();
      const result = await db.execute(
        `UPDATE project_schedules
         SET status = 'cancelled', actual_progress = NULL,
             actual_submitted_at = NULL, actual_node_ids = '[]',
             actual_node_statuses = '{}', updated_at = $1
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
             start_node_ids = $4, target_node_ids = $5,
             status = 'planned', updated_at = $6
         WHERE id = $7 AND status = 'cancelled'`,
        [
          input.startProgress, input.targetProgress, input.note,
          JSON.stringify(input.startNodeIds), JSON.stringify(input.targetNodeIds),
          new Date().toISOString(), id
        ]
      );
      if (result.rowsAffected !== 1) throw new Error("cancelled schedule not found");
    } catch (error) {
      throw new AppError("恢复项目安排失败。", error);
    }
  },

  async findPreviousActual(projectId: string, date: string): Promise<number | null> {
    try {
      const db = await getDatabase();
      const rows = await db.select<Array<{ actual_progress: number }>>(
        `SELECT actual_progress FROM project_schedules
         WHERE project_id = $1 AND scheduled_date < $2 AND status = 'submitted'
         ORDER BY scheduled_date DESC, updated_at DESC LIMIT 1`,
        [projectId, date]
      );
      return rows[0] ? Number(rows[0].actual_progress) : null;
    } catch (error) {
      throw new AppError("无法读取上一安排日的实际进度。", error);
    }
  },

  async findStartNodeIds(projectId: string, date: string): Promise<string[]> {
    try {
      const db = await getDatabase();
      const previous = await db.select<Array<{
        actual_node_ids: string;
      }>>(
        `SELECT actual_node_ids FROM project_schedules
         WHERE project_id = $1 AND scheduled_date < $2 AND status = 'submitted'
         ORDER BY scheduled_date DESC, updated_at DESC LIMIT 1`,
        [projectId, date]
      );
      if (previous[0]) {
        const actual = JSON.parse(previous[0].actual_node_ids) as string[];
        return [...new Set(actual)];
      }
      const completed = await db.select<Array<{ id: string }>>(
        `SELECT n.id FROM work_nodes n
         JOIN work_trees t ON t.id = n.tree_id
         WHERE t.project_id = $1 AND t.view_key = 'default'
           AND n.status = 'completed' AND n.node_type <> 'container'`,
        [projectId]
      );
      return completed.map((node) => node.id);
    } catch (error) {
      throw new AppError("无法读取安排起始节点。", error);
    }
  },

  async listProjectNodes(projectId: string): Promise<ScheduleNodeOption[]> {
    try {
      const db = await getDatabase();
      const rows = await db.select<Array<{
        id: string;
        title: string;
        status: ScheduleNodeOption["status"];
        is_optional: number;
      }>>(
        `SELECT n.id, n.title, n.status, n.is_optional
         FROM work_nodes n JOIN work_trees t ON t.id = n.tree_id
         WHERE t.project_id = $1 AND t.view_key = 'default'
           AND n.node_type <> 'container'
         ORDER BY n.created_at ASC`,
        [projectId]
      );
      return rows.map((row) => ({
        id: row.id,
        title: row.title,
        status: row.status,
        isOptional: Boolean(row.is_optional)
      }));
    } catch (error) {
      throw new AppError("无法读取项目工作树节点。", error);
    }
  },

  async attachWorkNode(id: string, workNodeId: string): Promise<void> {
    try {
      const db = await getDatabase();
      const result = await db.execute(
        `UPDATE project_schedules SET work_node_id = $1, updated_at = $2
         WHERE id = $3 AND status != 'cancelled'`,
        [workNodeId, new Date().toISOString(), id]
      );
      if (result.rowsAffected !== 1) throw new Error("schedule not found");
    } catch (error) {
      throw new AppError("关联节点安排失败。", error);
    }
  },

  async resetProjectProgress(projectId: string): Promise<void> {
    try {
      const db = await getDatabase();
      await db.execute(
        `INSERT INTO project_progress_reset_requests (id,project_id,created_at)
         VALUES ($1,$2,$3)`,
        [crypto.randomUUID(), projectId, new Date().toISOString()]
      );
    } catch (error) {
      throw new AppError("项目进度清零失败，原进度已保留。", error);
    }
  }
};
