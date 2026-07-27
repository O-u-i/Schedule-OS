import type {
  FolderEdge,
  FolderMemberNode,
  FolderTreeGraph,
  ProjectFolder,
  ProjectFolderCatalog
} from "../../features/worktree/types";
import { AppError } from "../../shared/errors";
import { getDatabase } from "./client";

interface FolderRow {
  id: string;
  name: string;
  description: string;
  viewport_x: number;
  viewport_y: number;
  zoom: number;
  settings: string;
  member_count: number;
  total_progress: number | null;
  created_at: string;
  updated_at: string;
}

interface MembershipRow {
  project_id: string;
  folder_id: string;
}

interface MemberRow {
  folder_id: string;
  project_id: string;
  name: string;
  description: string;
  status: FolderMemberNode["status"];
  color: string;
  custom_color: string;
  project_type: FolderMemberNode["projectType"];
  current_progress: number;
  position_x: number;
  position_y: number;
  width: number;
  height: number;
  created_at: string;
  updated_at: string;
}

interface EdgeRow {
  id: string;
  folder_id: string;
  source_project_id: string;
  target_project_id: string;
  created_at: string;
  updated_at: string;
}

function settingsJson(value: string): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(value);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? parsed as Record<string, unknown>
      : {};
  } catch {
    return {};
  }
}

function mapFolder(row: FolderRow): ProjectFolder {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    viewportX: Number(row.viewport_x),
    viewportY: Number(row.viewport_y),
    zoom: Number(row.zoom),
    settings: settingsJson(row.settings),
    memberCount: Number(row.member_count),
    totalProgress: Math.round(Number(row.total_progress ?? 0)),
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

function mapMember(row: MemberRow): FolderMemberNode {
  return {
    folderId: row.folder_id,
    projectId: row.project_id,
    name: row.name,
    description: row.description,
    status: row.status,
    color: row.color,
    customColor: row.custom_color,
    projectType: row.project_type,
    currentProgress: Number(row.current_progress),
    positionX: Number(row.position_x),
    positionY: Number(row.position_y),
    width: Number(row.width),
    height: Number(row.height),
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

function mapEdge(row: EdgeRow): FolderEdge {
  return {
    id: row.id,
    folderId: row.folder_id,
    sourceProjectId: row.source_project_id,
    targetProjectId: row.target_project_id,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

const FOLDER_SELECT = `
  SELECT f.*,
    COUNT(CASE WHEN m.project_id IS NOT NULL AND p.archived_at IS NULL THEN 1 END) AS member_count,
    AVG(CASE WHEN p.archived_at IS NULL THEN p.current_progress END) AS total_progress
  FROM project_folders f
  LEFT JOIN project_folder_members m ON m.folder_id = f.id
  LEFT JOIN projects p ON p.id = m.project_id
`;

export const projectFolderRepository = {
  async getCatalog(): Promise<ProjectFolderCatalog> {
    try {
      const db = await getDatabase();
      const [folders, memberships] = await Promise.all([
        db.select<FolderRow[]>(
          `${FOLDER_SELECT} GROUP BY f.id ORDER BY f.created_at, f.id`
        ),
        db.select<MembershipRow[]>(
          "SELECT project_id, folder_id FROM project_folder_members"
        )
      ]);
      return {
        folders: folders.map(mapFolder),
        projectFolderIds: Object.fromEntries(
          memberships.map((row) => [row.project_id, row.folder_id])
        )
      };
    } catch (error) {
      throw new AppError("无法加载项目文件夹。", error);
    }
  },

  async getGraph(folderId: string): Promise<FolderTreeGraph | null> {
    try {
      const db = await getDatabase();
      const folders = await db.select<FolderRow[]>(
        `${FOLDER_SELECT} WHERE f.id = $1 GROUP BY f.id LIMIT 1`,
        [folderId]
      );
      if (!folders[0]) return null;
      const [nodes, edges] = await Promise.all([
        db.select<MemberRow[]>(
          `SELECT m.*, p.name, p.description, p.status, p.color, p.custom_color,
             p.project_type, p.current_progress
           FROM project_folder_members m
           JOIN projects p ON p.id = m.project_id
           WHERE m.folder_id = $1 AND p.archived_at IS NULL
           ORDER BY m.position_x, m.position_y, m.project_id`,
          [folderId]
        ),
        db.select<EdgeRow[]>(
          `SELECT e.* FROM project_folder_edges e
           JOIN projects source ON source.id = e.source_project_id
           JOIN projects target ON target.id = e.target_project_id
           WHERE e.folder_id = $1
             AND source.archived_at IS NULL
             AND target.archived_at IS NULL
           ORDER BY e.created_at, e.id`,
          [folderId]
        )
      ]);
      return {
        folder: mapFolder(folders[0]),
        nodes: nodes.map(mapMember),
        edges: edges.map(mapEdge),
        orderedProjectIds: []
      };
    } catch (error) {
      throw new AppError("无法加载文件夹工作树。", error);
    }
  },

  async create(name: string, description: string): Promise<string> {
    try {
      const db = await getDatabase();
      const id = crypto.randomUUID();
      const timestamp = new Date().toISOString();
      await db.execute(
        `INSERT INTO project_folders (id,name,description,created_at,updated_at)
         VALUES ($1,$2,$3,$4,$4)`,
        [id, name, description, timestamp]
      );
      return id;
    } catch (error) {
      throw new AppError("创建文件夹失败。", error);
    }
  },

  async update(id: string, name: string, description: string): Promise<void> {
    try {
      const db = await getDatabase();
      const result = await db.execute(
        `UPDATE project_folders SET name=$1, description=$2, updated_at=$3 WHERE id=$4`,
        [name, description, new Date().toISOString(), id]
      );
      if (result.rowsAffected !== 1) throw new Error("folder not found");
    } catch (error) {
      throw new AppError("保存文件夹失败。", error);
    }
  },

  async delete(id: string): Promise<void> {
    try {
      const db = await getDatabase();
      const result = await db.execute("DELETE FROM project_folders WHERE id=$1", [id]);
      if (result.rowsAffected !== 1) throw new Error("folder not found");
    } catch (error) {
      throw new AppError("删除文件夹失败，项目未被更改。", error);
    }
  },

  async moveProject(projectId: string, folderId: string | null): Promise<void> {
    try {
      const db = await getDatabase();
      await db.execute(
        `INSERT INTO project_folder_move_requests
          (id,project_id,folder_id,position_x,position_y,created_at)
         VALUES ($1,$2,$3,80,80,$4)`,
        [crypto.randomUUID(), projectId, folderId, new Date().toISOString()]
      );
    } catch (error) {
      throw new AppError("移动项目失败，原文件夹归属已保留。", error);
    }
  },

  async updateNodePosition(projectId: string, x: number, y: number): Promise<void> {
    try {
      const db = await getDatabase();
      const result = await db.execute(
        `UPDATE project_folder_members
         SET position_x=$1, position_y=$2, updated_at=$3 WHERE project_id=$4`,
        [x, y, new Date().toISOString(), projectId]
      );
      if (result.rowsAffected !== 1) throw new Error("member not found");
    } catch (error) {
      throw new AppError("保存文件夹节点位置失败。", error);
    }
  },

  async updateNodeSize(projectId: string, width: number, height: number): Promise<void> {
    try {
      const db = await getDatabase();
      const result = await db.execute(
        `UPDATE project_folder_members
         SET width=$1, height=$2, updated_at=$3 WHERE project_id=$4`,
        [width, height, new Date().toISOString(), projectId]
      );
      if (result.rowsAffected !== 1) throw new Error("member not found");
    } catch (error) {
      throw new AppError("保存文件夹节点大小失败。", error);
    }
  },

  async updateNodePositions(
    folderId: string,
    positions: Array<{ projectId: string; x: number; y: number }>
  ): Promise<void> {
    try {
      const db = await getDatabase();
      await db.execute(
        `INSERT INTO project_folder_position_requests
          (id,folder_id,positions_json,created_at) VALUES ($1,$2,$3,$4)`,
        [crypto.randomUUID(), folderId, JSON.stringify(positions), new Date().toISOString()]
      );
    } catch (error) {
      throw new AppError("保存文件夹自动布局失败。", error);
    }
  },

  async saveViewport(folderId: string, x: number, y: number, zoom: number): Promise<void> {
    try {
      const db = await getDatabase();
      await db.execute(
        `UPDATE project_folders SET viewport_x=$1,viewport_y=$2,zoom=$3,updated_at=$4 WHERE id=$5`,
        [x, y, zoom, new Date().toISOString(), folderId]
      );
    } catch (error) {
      throw new AppError("保存文件夹视口失败。", error);
    }
  },

  async saveSettings(folderId: string, settings: Record<string, unknown>): Promise<void> {
    try {
      const db = await getDatabase();
      await db.execute(
        `UPDATE project_folders SET settings=$1,updated_at=$2 WHERE id=$3`,
        [JSON.stringify(settings), new Date().toISOString(), folderId]
      );
    } catch (error) {
      throw new AppError("保存文件夹画布设置失败。", error);
    }
  },

  async createEdge(
    folderId: string,
    sourceProjectId: string,
    targetProjectId: string
  ): Promise<string> {
    try {
      const db = await getDatabase();
      const id = crypto.randomUUID();
      const timestamp = new Date().toISOString();
      await db.execute(
        `INSERT INTO project_folder_edges
          (id,folder_id,source_project_id,target_project_id,created_at,updated_at)
         VALUES ($1,$2,$3,$4,$5,$5)`,
        [id, folderId, sourceProjectId, targetProjectId, timestamp]
      );
      return id;
    } catch (error) {
      throw new AppError("创建文件夹先后连线失败。", error);
    }
  },

  async deleteEdge(id: string): Promise<void> {
    try {
      const db = await getDatabase();
      const result = await db.execute("DELETE FROM project_folder_edges WHERE id=$1", [id]);
      if (result.rowsAffected !== 1) throw new Error("edge not found");
    } catch (error) {
      throw new AppError("删除文件夹连线失败。", error);
    }
  }
};
