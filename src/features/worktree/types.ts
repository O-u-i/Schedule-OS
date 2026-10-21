export const NODE_STATUSES = [
  "not_started",
  "in_progress",
  "completed",
  "blocked",
  "skipped"
] as const;
export type WorkNodeStatus = (typeof NODE_STATUSES)[number];

export const EDGE_RELATIONS = [
  "dependency",
  "sequence",
  "parallel",
  "optional",
  "merge",
  "reference"
] as const;
export type EdgeRelation = (typeof EDGE_RELATIONS)[number];

export type ProgressMode = "average" | "weighted";

export interface WorkTree {
  id: string;
  projectId: string;
  rootNodeId: string | null;
  viewportX: number;
  viewportY: number;
  zoom: number;
  settings: Record<string, unknown>;
  isFavorite: boolean;
  lastOpenedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface WorkNode {
  id: string;
  treeId: string;
  title: string;
  description: string;
  status: WorkNodeStatus;
  weight: number;
  includeInProgress: boolean;
  isOptional: boolean;
  nodeType: string;
  positionX: number;
  positionY: number;
  width: number;
  height: number;
  deadline: string | null;
  metadata: Record<string, unknown>;
  scheduleEntryId: string | null;
  scheduledDate: string | null;
  parentId?: string | null;
  plannedStart?: string | null;
  plannedEnd?: string | null;
  estimateMinutes?: number | null;
  acceptanceCriteria?: string;
  hasPlanningReferences?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface WorkEdge {
  id: string;
  treeId: string;
  sourceNodeId: string;
  targetNodeId: string;
  relationType: EdgeRelation;
  isRequired: boolean;
  label: string | null;
  metadata: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
}

export interface WorkTreeGraph {
  tree: WorkTree;
  nodes: WorkNode[];
  edges: WorkEdge[];
}

export interface WorkNodeDraft {
  title: string;
  description: string;
  status: WorkNodeStatus;
  weight: number;
  includeInProgress: boolean;
  isOptional: boolean;
  nodeType: string;
  positionX: number;
  positionY: number;
  width: number;
  height: number;
  deadline: string | null;
}

export interface WorkEdgeDraft {
  sourceNodeId: string;
  targetNodeId: string;
  relationType: EdgeRelation;
  isRequired: boolean;
  label: string | null;
}

export interface ProjectFolder {
  id: string;
  name: string;
  description: string;
  viewportX: number;
  viewportY: number;
  zoom: number;
  settings: Record<string, unknown>;
  memberCount: number;
  totalProgress: number;
  createdAt: string;
  updatedAt: string;
}

export interface FolderMemberNode {
  folderId: string;
  projectId: string;
  name: string;
  description: string;
  status: "active" | "paused" | "completed";
  color: string;
  customColor: string;
  projectType: "long_term" | "recurring";
  currentProgress: number;
  positionX: number;
  positionY: number;
  width: number;
  height: number;
  createdAt: string;
  updatedAt: string;
}

export interface FolderEdge {
  id: string;
  folderId: string;
  sourceProjectId: string;
  targetProjectId: string;
  createdAt: string;
  updatedAt: string;
}

export interface FolderTreeGraph {
  folder: ProjectFolder;
  nodes: FolderMemberNode[];
  edges: FolderEdge[];
  orderedProjectIds: string[];
}

export interface ProjectFolderCatalog {
  folders: ProjectFolder[];
  projectFolderIds: Record<string, string>;
}
