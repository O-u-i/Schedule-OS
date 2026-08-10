import { projectScheduleRepository } from "../../infrastructure/database/projectScheduleRepository";
import { publishDataChanged } from "../../infrastructure/events/dataChangeBus";
import { todayKey } from "../../shared/dates";
import { AppError } from "../../shared/errors";
import {
  canSubmitActual,
  normalizeScheduleDraft,
  type CheckInResult,
  type ScheduleDraft,
  type ScheduleNodeOption,
  type ScheduleUpdateDraft
} from "./domain";
import { NODE_STATUSES, type WorkNodeStatus } from "../worktree/types";

function uniqueValidNodeIds(ids: string[], nodes: ScheduleNodeOption[]): string[] {
  const valid = new Set(nodes.map((node) => node.id));
  const result = [...new Set(ids)];
  if (result.some((id) => !valid.has(id))) {
    throw new AppError("所选节点不属于这个项目的当前工作树。");
  }
  return result;
}

function nodeProjection(ids: string[], total: number): number {
  return total === 0 ? 0 : Math.round((new Set(ids).size / total) * 100);
}

function normalizeNodeStatuses(
  statuses: Record<string, WorkNodeStatus>,
  nodes: ScheduleNodeOption[]
): Record<string, WorkNodeStatus> {
  const validIds = new Set(nodes.map((node) => node.id));
  if (Object.keys(statuses).some((id) => !validIds.has(id))) {
    throw new AppError("节点状态包含不属于这个项目的节点。");
  }
  return Object.fromEntries(nodes.map((node) => {
    const status = statuses[node.id] ?? node.status;
    if (!NODE_STATUSES.includes(status)) throw new AppError("节点状态无效。");
    return [node.id, status];
  }));
}

export const scheduleService = {
  listRange: projectScheduleRepository.listRange,
  listToday: projectScheduleRepository.listToday,
  get: projectScheduleRepository.get,
  listProjectNodes: projectScheduleRepository.listProjectNodes,

  async prepareDrop(projectId: string, scheduledDate: string) {
    const [schedule, startNodeIds] = await Promise.all([
      projectScheduleRepository.findByProjectDate(projectId, scheduledDate),
      projectScheduleRepository.findStartNodeIds(projectId, scheduledDate)
    ]);
    return { schedule, startNodeIds };
  },

  async create(draft: ScheduleDraft): Promise<string> {
    const existing = await projectScheduleRepository.findByProjectDate(
      draft.projectId,
      draft.scheduledDate
    );
    if (existing) {
      if (draft.workNodeId && existing.workNodeId !== draft.workNodeId) {
        await projectScheduleRepository.attachWorkNode(existing.id, draft.workNodeId);
        await publishDataChanged("schedule", existing.id);
      }
      return existing.id;
    }
    if (draft.recurrenceTrackingMode === "checkin") {
      const input = normalizeScheduleDraft({
        ...draft,
        startNodeIds: [],
        targetNodeIds: [],
        targetProgress: draft.startProgress
      });
      const id = await projectScheduleRepository.create(input);
      await publishDataChanged("schedule", id);
      return id;
    }
    const [nodes, inheritedNodeIds] = await Promise.all([
      projectScheduleRepository.listProjectNodes(draft.projectId),
      draft.startNodeIds
        ? Promise.resolve(draft.startNodeIds)
        : projectScheduleRepository.findStartNodeIds(draft.projectId, draft.scheduledDate)
    ]);
    const startNodeIds = uniqueValidNodeIds(inheritedNodeIds, nodes);
    const targetNodeIds = uniqueValidNodeIds(
      draft.targetNodeIds ?? (draft.workNodeId ? [draft.workNodeId] : []),
      nodes
    ).filter((id) => !startNodeIds.includes(id));
    if (nodes.length === 0) {
      throw new AppError("工作树还没有节点，请先创建节点后再安排。");
    }
    if (targetNodeIds.length === 0) {
      throw new AppError("请至少选择一个今日目标节点。");
    }
    const inheritedStart = nodeProjection(startNodeIds, nodes.length);
    const projectedTarget = nodeProjection([...startNodeIds, ...targetNodeIds], nodes.length);
    const input = normalizeScheduleDraft({
      ...draft,
      startNodeIds,
      targetNodeIds,
      startProgress: inheritedStart,
      targetProgress: Math.max(inheritedStart, projectedTarget)
    });
    const id = await projectScheduleRepository.create(input);
    await publishDataChanged("schedule", id);
    return id;
  },

  async update(id: string, draft: ScheduleUpdateDraft): Promise<void> {
    const schedule = await projectScheduleRepository.get(id);
    if (!schedule) throw new AppError("安排不存在。");
    const nodes = await projectScheduleRepository.listProjectNodes(schedule.projectId);
    const startNodeIds = uniqueValidNodeIds(draft.startNodeIds, nodes);
    const targetNodeIds = uniqueValidNodeIds(draft.targetNodeIds, nodes)
      .filter((id) => !startNodeIds.includes(id));
    if (nodes.length === 0 || targetNodeIds.length === 0) {
      throw new AppError("请至少选择一个今日目标节点。");
    }
    const normalized = normalizeScheduleDraft({
      ...draft,
      targetNodeIds,
      projectId: schedule.projectId,
      scheduledDate: schedule.scheduledDate,
      startNodeIds,
      startProgress: nodeProjection(startNodeIds, nodes.length),
      targetProgress: nodeProjection([...startNodeIds, ...targetNodeIds], nodes.length)
    });
    await projectScheduleRepository.update(id, {
      startProgress: normalized.startProgress,
      targetProgress: normalized.targetProgress,
      note: normalized.note,
      startNodeIds,
      targetNodeIds
    });
    await publishDataChanged("schedule", id);
  },

  async submitActual(
    id: string,
    scheduledDate: string,
    nodeStatuses: Record<string, WorkNodeStatus>
  ): Promise<void> {
    if (!canSubmitActual(scheduledDate, todayKey())) {
      throw new AppError("未来日期的安排暂时不能提交实际进度。");
    }
    const schedule = await projectScheduleRepository.get(id);
    if (!schedule) throw new AppError("安排不存在。");
    if (schedule.recurrenceTrackingMode === "checkin") {
      throw new AppError("打卡安排请提交今日打卡结果。");
    }
    const nodes = await projectScheduleRepository.listProjectNodes(schedule.projectId);
    const statuses = normalizeNodeStatuses(nodeStatuses, nodes);
    const actualIds = nodes
      .filter((node) => statuses[node.id] === "completed")
      .map((node) => node.id);
    const progress = nodeProjection(actualIds, nodes.filter((node) => statuses[node.id] !== "skipped").length);
    await projectScheduleRepository.submitActual(id, progress, actualIds, statuses);
    await publishDataChanged("schedule", id);
    await publishDataChanged("worktree", schedule.projectId);
    await publishDataChanged("progress", id);
  },

  async submitCheckIns(
    id: string,
    scheduledDate: string,
    results: Record<string, CheckInResult | null>
  ): Promise<void> {
    if (!canSubmitActual(scheduledDate, todayKey())) {
      throw new AppError("未来日期的安排暂时不能提交打卡结果。");
    }
    const schedule = await projectScheduleRepository.get(id);
    if (!schedule) throw new AppError("安排不存在。");
    if (schedule.recurrenceTrackingMode !== "checkin") {
      throw new AppError("这不是打卡模式安排。");
    }
    const validIds = new Set(schedule.checkInItems.map((item) => item.id));
    if (
      Object.keys(results).length !== validIds.size
      || Object.keys(results).some((itemId) => !validIds.has(itemId))
      || Object.values(results).some(
        (result) => result !== null && result !== "completed" && result !== "missed"
      )
    ) {
      throw new AppError("打卡结果不完整或包含无效项目。");
    }
    await projectScheduleRepository.submitCheckIns(id, results);
    await publishDataChanged("schedule", id);
    await publishDataChanged("worktree", schedule.projectId);
    await publishDataChanged("progress", schedule.projectId);
  },

  async cancel(id: string): Promise<void> {
    await projectScheduleRepository.cancel(id);
    await publishDataChanged("schedule", id);
  },

  async reactivate(id: string, draft: ScheduleUpdateDraft): Promise<void> {
    const schedule = await projectScheduleRepository.get(id);
    if (!schedule) throw new AppError("安排不存在。");
    if (schedule.recurrenceTrackingMode === "checkin") {
      await projectScheduleRepository.reactivate(id, {
        startProgress: schedule.projectCurrentProgress,
        targetProgress: schedule.projectCurrentProgress,
        note: schedule.note,
        startNodeIds: [],
        targetNodeIds: []
      });
      await publishDataChanged("schedule", id);
      await publishDataChanged("progress", schedule.projectId);
      return;
    }
    const nodes = await projectScheduleRepository.listProjectNodes(schedule.projectId);
    const startNodeIds = uniqueValidNodeIds(draft.startNodeIds, nodes);
    const targetNodeIds = uniqueValidNodeIds(draft.targetNodeIds, nodes)
      .filter((id) => !startNodeIds.includes(id));
    const normalized = normalizeScheduleDraft({
      ...draft,
      projectId: schedule.projectId,
      scheduledDate: schedule.scheduledDate,
      startNodeIds,
      startProgress: nodeProjection(startNodeIds, nodes.length),
      targetProgress: nodeProjection([...startNodeIds, ...targetNodeIds], nodes.length)
    });
    await projectScheduleRepository.reactivate(id, {
      startProgress: normalized.startProgress,
      targetProgress: normalized.targetProgress,
      note: normalized.note,
      startNodeIds,
      targetNodeIds
    });
    await publishDataChanged("schedule", id);
  },

  async resetProjectProgress(projectId: string): Promise<void> {
    await projectScheduleRepository.resetProjectProgress(projectId);
    await publishDataChanged("worktree", projectId);
    await publishDataChanged("progress", projectId);
    await publishDataChanged("schedule", projectId);
  }
};
