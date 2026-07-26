import { AppError } from "../../shared/errors";

export const PROJECT_STATUSES = ["active", "paused", "completed"] as const;
export type ProjectStatus = (typeof PROJECT_STATUSES)[number];

export const PROJECT_COLORS = [
  "ocean",
  "violet",
  "emerald",
  "amber",
  "coral",
  "slate"
] as const;
export type ProjectColor = (typeof PROJECT_COLORS)[number];

export interface Project {
  id: string;
  name: string;
  description: string;
  currentProgress: number;
  status: ProjectStatus;
  color: ProjectColor;
  archivedAt: string | null;
  nextScheduleDate: string | null;
  nextTargetProgress: number | null;
  createdAt: string;
  updatedAt: string;
}

export interface ProjectDraft {
  name: string;
  description: string;
  status: ProjectStatus;
  color: ProjectColor;
}

export function normalizeProjectDraft(draft: ProjectDraft): ProjectDraft {
  const name = draft.name.trim();
  if (!name) throw new AppError("请输入项目名称。");
  if (!PROJECT_STATUSES.includes(draft.status)) {
    throw new AppError("项目状态无效。");
  }
  if (!PROJECT_COLORS.includes(draft.color)) {
    throw new AppError("项目颜色无效。");
  }
  return { ...draft, name, description: draft.description.trim() };
}
