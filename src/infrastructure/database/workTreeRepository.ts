import type {
  EdgeRelation,
  WorkEdge,
  WorkEdgeDraft,
  WorkNode,
  WorkNodeDraft,
  WorkNodeStatus,
  WorkTree,
  WorkTreeGraph
} from "../../features/worktree/types";
import { AppError } from "../../shared/errors";
import { getDatabase } from "./client";
import { hasPlanningHistory, PLANNING_HISTORY_NOTICE } from "../../features/worktree/utils/planningHistoryGuard";

interface TreeRow {
  id: string;
  project_id: string;
  root_node_id: string | null;
  viewport_x: number;
  viewport_y: number;
  zoom: number;
  settings: string;
  is_favorite: number;
  last_opened_at: string | null;
  created_at: string;
  updated_at: string;
}

interface NodeRow {
  id: string;
  tree_id: string;
  title: string;
  description: string;
  status: WorkNodeStatus;
  weight: number;
  include_in_progress: number;
  is_optional: number;
  node_type: string;
  position_x: number;
  position_y: number;
  width: number;
  height: number;
  deadline: string | null;
  metadata: string;
  schedule_entry_id: string | null;
  scheduled_date: string | null;
  parent_id: string | null;
  planned_start: string | null;
  planned_end: string | null;
  estimate_minutes: number | null;
  acceptance_criteria: string;
  has_planning_references: number;
  created_at: string;
  updated_at: string;
}

interface EdgeRow {
  id: string;
  tree_id: string;
  source_node_id: string;
  target_node_id: string;
  relation_type: EdgeRelation;
  is_required: number;
  label: string | null;
  metadata: string;
  created_at: string;
  updated_at: string;
}

function objectJson(value: string): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(value);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

function mapTree(row: TreeRow): WorkTree {
  return {
    id: row.id,
    projectId: row.project_id,
    rootNodeId: row.root_node_id,
    viewportX: Number(row.viewport_x),
    viewportY: Number(row.viewport_y),
    zoom: Number(row.zoom),
    settings: objectJson(row.settings),
    isFavorite: Boolean(row.is_favorite),
    lastOpenedAt: row.last_opened_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

function mapNode(row: NodeRow): WorkNode {
  return {
    id: row.id,
    treeId: row.tree_id,
    title: row.title,
    description: row.description,
    status: row.status,
    weight: Number(row.weight),
    includeInProgress: Boolean(row.include_in_progress),
    isOptional: Boolean(row.is_optional),
    nodeType: row.node_type,
    positionX: Number(row.position_x),
    positionY: Number(row.position_y),
    width: Number(row.width),
    height: Number(row.height),
    deadline: row.deadline,
    metadata: objectJson(row.metadata),
    scheduleEntryId: row.schedule_entry_id,
    scheduledDate: row.scheduled_date,
    parentId: row.parent_id ?? null,
    plannedStart: row.planned_start ?? null,
    plannedEnd: row.planned_end ?? null,
    estimateMinutes: row.estimate_minutes == null ? null : Number(row.estimate_minutes),
    acceptanceCriteria: row.acceptance_criteria ?? "",
    hasPlanningReferences: Boolean(row.has_planning_references),
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

function mapEdge(row: EdgeRow): WorkEdge {
  return {
    id: row.id,
    treeId: row.tree_id,
    sourceNodeId: row.source_node_id,
    targetNodeId: row.target_node_id,
    relationType: row.relation_type,
    isRequired: Boolean(row.is_required),
    label: row.label,
    metadata: objectJson(row.metadata),
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

const NODE_SELECT = `
  SELECT n.*,
    (EXISTS(SELECT 1 FROM planning_commitments c WHERE c.node_id=n.id)
     OR EXISTS(SELECT 1 FROM planning_evidence e WHERE e.node_id=n.id)) AS has_planning_references,
    (SELECT s.id FROM project_schedules s
     WHERE s.work_node_id = n.id AND s.status != 'cancelled'
     ORDER BY s.scheduled_date ASC LIMIT 1) AS schedule_entry_id,
    (SELECT s.scheduled_date FROM project_schedules s
     WHERE s.work_node_id = n.id AND s.status != 'cancelled'
     ORDER BY s.scheduled_date ASC LIMIT 1) AS scheduled_date
  FROM work_nodes n
`;
const GRAPH_METADATA_NOTICE = "此工作树的节点或连线扩展信息无法安全解析。为保留原始数据，已停止整图撤销 / 重做；不涉及扩展信息的节点编辑和画布移动仍可保存。";

export const workTreeRepository = {
  async getByProject(projectId: string): Promise<WorkTreeGraph | null> {
    try {
      const db = await getDatabase();
      const trees = await db.select<TreeRow[]>(
        `SELECT * FROM work_trees
         WHERE project_id = $1 AND view_key = 'default' LIMIT 1`,
        [projectId]
      );
      if (!trees[0]) return null;
      const tree = mapTree(trees[0]);
      const [nodes, edges] = await Promise.all([
        db.select<NodeRow[]>(
          `${NODE_SELECT} WHERE n.tree_id = $1 ORDER BY n.created_at`,
          [tree.id]
        ),
        db.select<EdgeRow[]>(
          "SELECT * FROM work_edges WHERE tree_id = $1 ORDER BY created_at",
          [tree.id]
        )
      ]);
      return { tree, nodes: nodes.map(mapNode), edges: edges.map(mapEdge) };
    } catch (error) {
      throw new AppError("无法加载工作树。", error);
    }
  },

  async touch(treeId: string): Promise<void> {
    const timestamp = new Date().toISOString();
    const db = await getDatabase();
    await db.execute(
      "UPDATE work_trees SET last_opened_at = $1, updated_at = $1 WHERE id = $2",
      [timestamp, treeId]
    );
  },

  async setFavorite(treeId: string, favorite: boolean): Promise<void> {
    try {
      const db = await getDatabase();
      const timestamp = new Date().toISOString();
      await db.execute(
        `UPDATE work_trees
         SET is_favorite = $1, updated_at = $2 WHERE id = $3`,
        [favorite ? 1 : 0, timestamp, treeId]
      );
    } catch (error) {
      throw new AppError("更新收藏状态失败。", error);
    }
  },

  async saveViewport(treeId: string, x: number, y: number, zoom: number): Promise<void> {
    try {
      const db = await getDatabase();
      await db.execute(
        `UPDATE work_trees
         SET viewport_x = $1, viewport_y = $2, zoom = $3, updated_at = $4
         WHERE id = $5`,
        [x, y, zoom, new Date().toISOString(), treeId]
      );
    } catch (error) {
      throw new AppError("保存画布视口失败。", error);
    }
  },

  async saveSettings(treeId: string, settings: Record<string, unknown>): Promise<void> {
    try {
      const db = await getDatabase();
      const result = await db.execute(
        `UPDATE work_trees SET settings = $1, updated_at = $2 WHERE id = $3`,
        [JSON.stringify(settings), new Date().toISOString(), treeId]
      );
      if (result.rowsAffected !== 1) throw new Error("tree not found");
    } catch (error) {
      throw new AppError("保存画布设置失败。", error);
    }
  },

  async createNode(treeId: string, draft: WorkNodeDraft): Promise<string> {
    try {
      const db = await getDatabase();
      const id = crypto.randomUUID();
      const timestamp = new Date().toISOString();
      await db.execute(
        `INSERT INTO work_nodes
          (id, tree_id, title, description, status, weight, include_in_progress,
           is_optional, node_type, position_x, position_y, width, height,
           deadline, created_at, updated_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$15)`,
        [
          id, treeId, draft.title, draft.description, draft.status, draft.weight,
          draft.includeInProgress ? 1 : 0, draft.isOptional ? 1 : 0, draft.nodeType,
          draft.positionX, draft.positionY, draft.width, draft.height, draft.deadline, timestamp
        ]
      );
      return id;
    } catch (error) {
      throw new AppError("创建节点失败。", error);
    }
  },

  async updateNode(id: string, draft: WorkNodeDraft): Promise<void> {
    try {
      const db = await getDatabase();
      const result = await db.execute(
        `UPDATE work_nodes SET title=$1, description=$2, status=$3, weight=$4,
          include_in_progress=$5, is_optional=$6, node_type=$7,
          position_x=$8, position_y=$9, width=$10, height=$11,
          deadline=$12, updated_at=$13
         WHERE id=$14`,
        [
          draft.title, draft.description, draft.status, draft.weight,
          draft.includeInProgress ? 1 : 0, draft.isOptional ? 1 : 0, draft.nodeType,
          draft.positionX, draft.positionY, draft.width, draft.height,
          draft.deadline, new Date().toISOString(), id
        ]
      );
      if (result.rowsAffected !== 1) throw new Error("node not found");
    } catch (error) {
      throw new AppError("保存节点失败。", error);
    }
  },

  async updateNodePosition(id: string, x: number, y: number): Promise<void> {
    try {
      const db = await getDatabase();
      await db.execute(
        "UPDATE work_nodes SET position_x=$1, position_y=$2, updated_at=$3 WHERE id=$4",
        [x, y, new Date().toISOString(), id]
      );
    } catch (error) {
      throw new AppError("保存节点位置失败。", error);
    }
  },

  async updateNodeSize(id: string, width: number, height: number): Promise<void> {
    try {
      const db = await getDatabase();
      const result = await db.execute(
        "UPDATE work_nodes SET width=$1, height=$2, updated_at=$3 WHERE id=$4",
        [width, height, new Date().toISOString(), id]
      );
      if (result.rowsAffected !== 1) throw new Error("node not found");
    } catch (error) {
      throw new AppError("保存节点大小失败。", error);
    }
  },

  async updateNodePositions(
    treeId: string,
    positions: Array<{ id: string; x: number; y: number }>
  ): Promise<void> {
    try {
      const db = await getDatabase();
      await db.execute(
        `INSERT INTO work_node_position_requests
           (id, tree_id, positions_json, created_at)
         VALUES ($1, $2, $3, $4)`,
        [
          crypto.randomUUID(),
          treeId,
          JSON.stringify(positions),
          new Date().toISOString()
        ]
      );
    } catch (error) {
      throw new AppError("保存自动布局失败。", error);
    }
  },

  async deleteNode(id: string): Promise<void> {
    try {
      const db = await getDatabase();
      const result = await db.execute("DELETE FROM work_nodes WHERE id = $1", [id]);
      if (result.rowsAffected !== 1) throw new Error("node not found");
    } catch (error) {
      throw new AppError("删除节点失败，相关安排未被更改。", error);
    }
  },

  async createEdge(treeId: string, draft: WorkEdgeDraft): Promise<string> {
    try {
      const db = await getDatabase();
      const id = crypto.randomUUID();
      const timestamp = new Date().toISOString();
      await db.execute(
        `INSERT INTO work_edges
          (id,tree_id,source_node_id,target_node_id,relation_type,is_required,label,created_at,updated_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$8)`,
        [
          id, treeId, draft.sourceNodeId, draft.targetNodeId, draft.relationType,
          draft.isRequired ? 1 : 0, draft.label, timestamp
        ]
      );
      return id;
    } catch (error) {
      throw new AppError("创建连线失败。", error);
    }
  },

  async updateEdge(id: string, relationType: EdgeRelation, label: string | null): Promise<void> {
    try {
      const db = await getDatabase();
      await db.execute(
        `UPDATE work_edges SET relation_type=$1, label=$2, updated_at=$3 WHERE id=$4`,
        [relationType, label, new Date().toISOString(), id]
      );
    } catch (error) {
      throw new AppError("保存连线失败。", error);
    }
  },

  async deleteEdge(id: string): Promise<void> {
    try {
      const db = await getDatabase();
      await db.execute("DELETE FROM work_edges WHERE id=$1", [id]);
    } catch (error) {
      throw new AppError("删除连线失败。", error);
    }
  },

  async reset(treeId: string): Promise<void> {
    try {
      const db = await getDatabase();
      await db.execute("DELETE FROM work_nodes WHERE tree_id = $1", [treeId]);
    } catch (error) {
      throw new AppError("重置工作树失败，原数据未被更改。", error);
    }
  },

  async replaceGraph(graph: WorkTreeGraph): Promise<void> {
    if (hasPlanningHistory(graph)) throw new AppError(PLANNING_HISTORY_NOTICE);
    if ([...graph.nodes, ...graph.edges].some(({ metadata }) => !metadata || typeof metadata !== "object" || Array.isArray(metadata))) throw new AppError(GRAPH_METADATA_NOTICE);
    const current = await this.getByProject(graph.tree.projectId);
    if (hasPlanningHistory(current)) throw new AppError(PLANNING_HISTORY_NOTICE);
    const db = await getDatabase();
    try {
      // mapNode/mapEdge deliberately keep legacy graphs readable. Check the raw
      // source before a full restore can replace unreadable metadata with {}.
      const unreadable = await db.select<Array<{ id: string }>>(
        `SELECT id FROM work_nodes WHERE tree_id = $1
           AND CASE WHEN json_valid(metadata) THEN json_type(metadata) != 'object' ELSE 1 END
         UNION ALL
         SELECT id FROM work_edges WHERE tree_id = $1
           AND CASE WHEN json_valid(metadata) THEN json_type(metadata) != 'object' ELSE 1 END
         LIMIT 1`,
        [graph.tree.id]
      );
      if (unreadable.length) throw new AppError(GRAPH_METADATA_NOTICE);
      await db.execute(
        `INSERT INTO work_tree_restore_requests
           (id, tree_id, nodes_json, edges_json, created_at)
         VALUES ($1, $2, $3, $4, $5)`,
        [
          crypto.randomUUID(),
          graph.tree.id,
          JSON.stringify(graph.nodes),
          JSON.stringify(graph.edges),
          new Date().toISOString()
        ]
      );
    } catch (error) {
      if (error instanceof AppError) throw error;
      throw new AppError("恢复工作树历史失败，原数据未被更改。", error);
    }
  }
};
