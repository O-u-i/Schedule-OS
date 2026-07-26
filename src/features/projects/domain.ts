import { AppError } from "../../shared/errors";

export interface Project {
  id: string;
  name: string;
  description: string;
  progress: number;
  taskCount: number;
  completedCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface ProjectDraft {
  name: string;
  description: string;
}

export function normalizeProjectDraft(draft: ProjectDraft): ProjectDraft {
  const name = draft.name.trim();
  if (!name) {
    throw new AppError("请输入项目名称。");
  }
  return { name, description: draft.description.trim() };
}

export function calculateProjectProgress(progressValues: number[]): number {
  if (progressValues.length === 0) return 0;
  return Math.round(
    progressValues.reduce((total, progress) => total + progress, 0) /
      progressValues.length
  );
}

