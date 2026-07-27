import { projectFolderRepository } from "../../infrastructure/database/projectFolderRepository";
import { publishDataChanged } from "../../infrastructure/events/dataChangeBus";
import { AppError } from "../../shared/errors";
import type { FolderTreeGraph } from "./types";
import {
  topologicalProjectOrder,
  wouldCreateFolderCycle
} from "./utils/topologicalSort";

function normalizeFolder(name: string, description: string) {
  const normalizedName = name.trim();
  if (!normalizedName) throw new AppError("请输入文件夹名称。");
  if (normalizedName.length > 80) throw new AppError("文件夹名称不能超过 80 个字符。");
  return { name: normalizedName, description: description.trim() };
}

function validPoint(value: number): boolean {
  return Number.isFinite(value) && Math.abs(value) <= 1_000_000;
}

export const folderService = {
  getCatalog: () => projectFolderRepository.getCatalog(),

  async load(folderId: string): Promise<FolderTreeGraph> {
    if (!folderId.trim()) throw new AppError("文件夹 ID 无效。");
    const graph = await projectFolderRepository.getGraph(folderId);
    if (!graph) throw new AppError("文件夹不存在。");
    graph.orderedProjectIds = topologicalProjectOrder(graph.nodes, graph.edges);
    return graph;
  },

  async create(name: string, description = ""): Promise<string> {
    const normalized = normalizeFolder(name, description);
    const id = await projectFolderRepository.create(normalized.name, normalized.description);
    await publishDataChanged("folder", id);
    return id;
  },

  async update(id: string, name: string, description = ""): Promise<void> {
    const normalized = normalizeFolder(name, description);
    await projectFolderRepository.update(id, normalized.name, normalized.description);
    await publishDataChanged("folder", id);
  },

  async delete(id: string): Promise<void> {
    await projectFolderRepository.delete(id);
    await publishDataChanged("folder", id);
  },

  async moveProject(projectId: string, folderId: string | null): Promise<void> {
    if (!projectId.trim()) throw new AppError("项目 ID 无效。");
    await projectFolderRepository.moveProject(projectId, folderId);
    await publishDataChanged("folder", folderId ?? projectId);
  },

  async moveNode(projectId: string, x: number, y: number): Promise<void> {
    if (!validPoint(x) || !validPoint(y)) throw new AppError("文件夹节点位置无效。");
    await projectFolderRepository.updateNodePosition(projectId, x, y);
    await publishDataChanged("folder", projectId);
  },

  async resizeNode(projectId: string, width: number, height: number): Promise<void> {
    if (
      !Number.isFinite(width) || !Number.isFinite(height)
      || width < 150 || width > 520 || height < 64 || height > 360
    ) {
      throw new AppError("文件夹节点大小无效。");
    }
    await projectFolderRepository.updateNodeSize(projectId, width, height);
    await publishDataChanged("folder", projectId);
  },

  async moveNodes(
    folderId: string,
    positions: Array<{ projectId: string; x: number; y: number }>
  ): Promise<void> {
    if (positions.some((position) => !position.projectId || !validPoint(position.x) || !validPoint(position.y))) {
      throw new AppError("自动布局包含无效项目位置。");
    }
    await projectFolderRepository.updateNodePositions(folderId, positions);
    await publishDataChanged("folder", folderId);
  },

  async createEdge(
    graph: FolderTreeGraph,
    sourceProjectId: string,
    targetProjectId: string
  ): Promise<string> {
    if (sourceProjectId === targetProjectId) throw new AppError("项目不能连接到自身。");
    const members = new Set(graph.nodes.map((node) => node.projectId));
    if (!members.has(sourceProjectId) || !members.has(targetProjectId)) {
      throw new AppError("只能连接同一文件夹内的项目。");
    }
    if (graph.edges.some((edge) =>
      edge.sourceProjectId === sourceProjectId && edge.targetProjectId === targetProjectId
    )) {
      throw new AppError("这条先后关系已经存在。");
    }
    if (wouldCreateFolderCycle(graph.nodes, graph.edges, sourceProjectId, targetProjectId)) {
      throw new AppError("该连线会形成循环依赖。");
    }
    const id = await projectFolderRepository.createEdge(
      graph.folder.id,
      sourceProjectId,
      targetProjectId
    );
    await publishDataChanged("folder", graph.folder.id);
    return id;
  },

  async deleteEdge(id: string, folderId: string): Promise<void> {
    await projectFolderRepository.deleteEdge(id);
    await publishDataChanged("folder", folderId);
  },

  async saveViewport(folderId: string, x: number, y: number, zoom: number): Promise<void> {
    if (![x, y, zoom].every(Number.isFinite) || zoom < 0.1 || zoom > 4) {
      throw new AppError("文件夹画布视口无效。");
    }
    await projectFolderRepository.saveViewport(folderId, x, y, zoom);
  },

  async saveSettings(folderId: string, settings: Record<string, unknown>): Promise<void> {
    await projectFolderRepository.saveSettings(folderId, settings);
    await publishDataChanged("folder", folderId);
  }
};
