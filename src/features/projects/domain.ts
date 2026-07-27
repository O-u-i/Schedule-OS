import { AppError } from "../../shared/errors";
import type { ProgressMode } from "../worktree/types";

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
export type ProjectType = "long_term" | "recurring";
export type RecurrenceKind = "weekly" | "monthly" | "interval";

export interface Project {
  id: string;
  name: string;
  description: string;
  currentProgress: number;
  progressMode: ProgressMode;
  progressSource: "legacy" | "work_tree";
  legacyProgress: number;
  status: ProjectStatus;
  color: ProjectColor;
  customColor: string;
  projectType: ProjectType;
  recurrenceKind: RecurrenceKind | null;
  recurrenceValue: number | null;
  recurrenceStartDate: string | null;
  recurrenceEndDate: string | null;
  recurrenceCount: number | null;
  scheduledDays: number;
  submittedDays: number;
  averageActualIncrease: number | null;
  averageTargetVariance: number | null;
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
  customColor: string;
  projectType: ProjectType;
  recurrenceKind: RecurrenceKind | null;
  recurrenceValue: number | null;
  recurrenceStartDate: string | null;
  recurrenceEndDate: string | null;
  recurrenceCount: number | null;
}

export interface ProjectProgressSettings {
  progressMode: ProgressMode;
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
  if (!/^#[0-9a-fA-F]{6}$/.test(draft.customColor)) {
    throw new AppError("项目颜色必须是有效的十六进制颜色。");
  }
  if (!["long_term", "recurring"].includes(draft.projectType)) {
    throw new AppError("项目类型无效。");
  }
  if (draft.projectType === "recurring") {
    if (!draft.recurrenceKind || !draft.recurrenceStartDate) {
      throw new AppError("请完整设置周期方式和开始日期。");
    }
    if (draft.recurrenceEndDate && draft.recurrenceCount) {
      throw new AppError("周期终止日期和周期次数只能填写一个。");
    }
    if (draft.recurrenceEndDate && draft.recurrenceEndDate < draft.recurrenceStartDate) {
      throw new AppError("周期终止日期不能早于开始日期。");
    }
    if (
      draft.recurrenceCount !== null &&
      (!Number.isInteger(draft.recurrenceCount) || draft.recurrenceCount < 1)
    ) {
      throw new AppError("周期次数必须是正整数。");
    }
    const maximum = draft.recurrenceKind === "weekly" ? 7 : draft.recurrenceKind === "monthly" ? 31 : 365;
    if (
      !Number.isInteger(draft.recurrenceValue) ||
      draft.recurrenceValue === null ||
      draft.recurrenceValue < 1 ||
      draft.recurrenceValue > maximum
    ) {
      throw new AppError("周期数值超出允许范围。");
    }
  }
  return { ...draft, name, description: draft.description.trim() };
}
