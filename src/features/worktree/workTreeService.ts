import { projectRepository } from "../../infrastructure/database/projectRepository";
import { workTreeRepository } from "../../infrastructure/database/workTreeRepository";
import { publishDataChanged } from "../../infrastructure/events/dataChangeBus";
import { isCivilDate, type ScheduleDraft } from "../schedule/domain";
import { scheduleService } from "../schedule/scheduleService";
import { AppError } from "../../shared/errors";
import {
  EDGE_RELATIONS,
  NODE_STATUSES,
  type EdgeRelation,
  type WorkEdgeDraft,
  type WorkNodeDraft,
  type WorkNodeStatus
} from "./types";
import { validateNewEdge } from "./utils/validateGraph";

function normalizeNode(draft: WorkNodeDraft): WorkNodeDraft {
  const title = draft.title.trim();
  if (!title) throw new AppError("请输入节点标题。");
  if (!NODE_STATUSES.includes(draft.status)) throw new AppError("节点状态无效。");
  if (!Number.isInteger(draft.weight) || draft.weight <= 0) {
    throw new AppError("节点权重必须是正整数。");
  }
  if (draft.deadline && !isCivilDate(draft.deadline)) {
    throw new AppError("截止日期无效。");
  }
  if (!Number.isFinite(draft.positionX) || !Number.isFinite(draft.positionY)) {
    throw new AppError("节点位置无效。");
  }
  if (
    !Number.isFinite(draft.width) ||
    !Number.isFinite(draft.height) ||
    draft.width < 140 ||
    draft.width > 520 ||
    draft.height < 64 ||
    draft.height > 360
  ) {
    throw new AppError("节点大小无效。");
  }
  return {
    ...draft,
    title,
    description: draft.description.trim(),
    nodeType: draft.nodeType.trim() || "task"
  };
}

export const workTreeService = {
  async load(projectId: string) {
    if (!projectId.trim()) throw new AppError("项目 ID 无效。");
    const [project, graph] = await Promise.all([
      projectRepository.get(projectId),
      workTreeRepository.getByProject(projectId)
    ]);
    if (!project) throw new AppError("项目不存在或已经归档。");
    if (!graph) throw new AppError("项目工作树不存在，请从备份恢复或重新创建项目。");
    void workTreeRepository.touch(graph.tree.id).catch((error) => {
      console.warn("更新工作树最近打开时间失败", error);
    });
    return { project, graph };
  },

  async createNode(treeId: string, draft: WorkNodeDraft): Promise<string> {
    const id = await workTreeRepository.createNode(treeId, normalizeNode(draft));
    await publishDataChanged("worktree", id);
    await publishDataChanged("progress", id);
    return id;
  },

  async updateNode(id: string, draft: WorkNodeDraft): Promise<void> {
    await workTreeRepository.updateNode(id, normalizeNode(draft));
    await publishDataChanged("worktree", id);
    await publishDataChanged("progress", id);
  },

  async moveNode(id: string, x: number, y: number): Promise<void> {
    if (!Number.isFinite(x) || !Number.isFinite(y)) {
      throw new AppError("节点位置无效。");
    }
    await workTreeRepository.updateNodePosition(id, x, y);
    await publishDataChanged("worktree", id);
  },

  async resizeNode(id: string, width: number, height: number): Promise<void> {
    if (
      !Number.isFinite(width) ||
      !Number.isFinite(height) ||
      width < 140 ||
      width > 520 ||
      height < 64 ||
      height > 360
    ) {
      throw new AppError("节点大小无效。");
    }
    await workTreeRepository.updateNodeSize(id, width, height);
    await publishDataChanged("worktree", id);
  },

  async moveNodes(
    treeId: string,
    positions: Array<{ id: string; x: number; y: number }>
  ): Promise<void> {
    if (
      positions.some(
        (position) =>
          !position.id ||
          !Number.isFinite(position.x) ||
          !Number.isFinite(position.y)
      )
    ) {
      throw new AppError("自动布局包含无效节点位置。");
    }
    await workTreeRepository.updateNodePositions(treeId, positions);
    await publishDataChanged("worktree", treeId);
  },

  async deleteNode(id: string): Promise<void> {
    await workTreeRepository.deleteNode(id);
    await publishDataChanged("worktree", id);
    await publishDataChanged("schedule", id);
    await publishDataChanged("progress", id);
  },

  async createEdge(
    treeId: string,
    edges: Parameters<typeof validateNewEdge>[0],
    draft: WorkEdgeDraft
  ): Promise<string> {
    if (!EDGE_RELATIONS.includes(draft.relationType)) {
      throw new AppError("连线关系无效。");
    }
    validateNewEdge(
      edges,
      draft.sourceNodeId,
      draft.targetNodeId,
      draft.relationType
    );
    const id = await workTreeRepository.createEdge(treeId, draft);
    await publishDataChanged("worktree", id);
    return id;
  },

  async updateEdge(
    id: string,
    relationType: EdgeRelation,
    label: string | null,
    edges?: Parameters<typeof validateNewEdge>[0],
    current?: { sourceNodeId: string; targetNodeId: string }
  ) {
    if (!EDGE_RELATIONS.includes(relationType)) throw new AppError("连线关系无效。");
    if (edges && current) {
      validateNewEdge(
        edges.filter((edge) => edge.id !== id),
        current.sourceNodeId,
        current.targetNodeId,
        relationType
      );
    }
    await workTreeRepository.updateEdge(id, relationType, label?.trim() || null);
    await publishDataChanged("worktree", id);
  },

  async deleteEdge(id: string): Promise<void> {
    await workTreeRepository.deleteEdge(id);
    await publishDataChanged("worktree", id);
  },

  async saveViewport(treeId: string, x: number, y: number, zoom: number) {
    if (![x, y, zoom].every(Number.isFinite) || zoom < 0.1 || zoom > 4) {
      throw new AppError("画布视口无效。");
    }
    await workTreeRepository.saveViewport(treeId, x, y, zoom);
  },

  async saveSettings(treeId: string, settings: Record<string, unknown>) {
    await workTreeRepository.saveSettings(treeId, settings);
    await publishDataChanged("worktree", treeId);
  },

  async setFavorite(treeId: string, favorite: boolean) {
    await workTreeRepository.setFavorite(treeId, favorite);
    await publishDataChanged("worktree", treeId);
  },

  async reset(treeId: string) {
    await workTreeRepository.reset(treeId);
    await publishDataChanged("worktree", treeId);
    await publishDataChanged("progress", treeId);
  },

  async replaceGraph(graph: Awaited<ReturnType<typeof workTreeRepository.getByProject>>) {
    if (!graph) throw new AppError("没有可恢复的工作树快照。");
    await workTreeRepository.replaceGraph(graph);
    await publishDataChanged("worktree", graph.tree.id);
    await publishDataChanged("progress", graph.tree.projectId);
    await publishDataChanged("schedule", graph.tree.projectId);
  },

  async scheduleNode(
    projectId: string,
    nodeId: string,
    date: string,
    currentProgress: number
  ): Promise<string> {
    const draft: ScheduleDraft = {
      projectId,
      workNodeId: nodeId,
      targetNodeIds: [nodeId],
      scheduledDate: date,
      startProgress: currentProgress,
      targetProgress: Math.min(100, currentProgress + 10),
      note: "来自工作树节点"
    };
    const id = await scheduleService.create(draft);
    await publishDataChanged("worktree", nodeId);
    return id;
  },

  statusLabel(status: WorkNodeStatus) {
    return {
      not_started: "未开始",
      in_progress: "进行中",
      completed: "已完成",
      blocked: "阻塞",
      skipped: "已跳过"
    }[status];
  }
};
