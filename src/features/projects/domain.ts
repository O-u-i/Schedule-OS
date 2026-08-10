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

export interface ProjectColorPreset {
  id: string;
  label: string;
  hex: string;
  legacyColor: ProjectColor;
}

export const PROJECT_COLOR_PRESETS: readonly ProjectColorPreset[] = [
  { id: "sky", label: "天蓝", hex: "#3B82F6", legacyColor: "ocean" },
  { id: "ocean", label: "海蓝", hex: "#2563EB", legacyColor: "ocean" },
  { id: "indigo", label: "靛蓝", hex: "#4F46E5", legacyColor: "ocean" },
  { id: "violet", label: "紫罗兰", hex: "#7C3AED", legacyColor: "violet" },
  { id: "purple", label: "深紫", hex: "#9333EA", legacyColor: "violet" },
  { id: "magenta", label: "洋红", hex: "#C026D3", legacyColor: "violet" },
  { id: "rose", label: "玫红", hex: "#E11D48", legacyColor: "coral" },
  { id: "red", label: "红色", hex: "#DC2626", legacyColor: "coral" },
  { id: "coral", label: "珊瑚", hex: "#EA580C", legacyColor: "coral" },
  { id: "orange", label: "橙色", hex: "#F97316", legacyColor: "amber" },
  { id: "amber", label: "琥珀", hex: "#D97706", legacyColor: "amber" },
  { id: "yellow", label: "金黄", hex: "#CA8A04", legacyColor: "amber" },
  { id: "lime", label: "青柠", hex: "#65A30D", legacyColor: "emerald" },
  { id: "green", label: "绿色", hex: "#16A34A", legacyColor: "emerald" },
  { id: "emerald", label: "翠绿", hex: "#059669", legacyColor: "emerald" },
  { id: "teal", label: "青色", hex: "#0D9488", legacyColor: "emerald" },
  { id: "cyan", label: "湖蓝", hex: "#0891B2", legacyColor: "ocean" },
  { id: "slate", label: "石板灰", hex: "#64748B", legacyColor: "slate" }
] as const;
export type ProjectType = "long_term" | "recurring";
export type RecurrenceKind = "weekly" | "monthly" | "interval";
export type RecurrenceTrackingMode = "node" | "checkin";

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
  recurrenceTrackingMode: RecurrenceTrackingMode;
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
  recurrenceTrackingMode: RecurrenceTrackingMode;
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
    if (!["node", "checkin"].includes(draft.recurrenceTrackingMode)) {
      throw new AppError("周期项目安排模式无效。");
    }
  }
  return {
    ...draft,
    name,
    description: draft.description.trim(),
    recurrenceTrackingMode: draft.projectType === "recurring"
      ? draft.recurrenceTrackingMode
      : "node"
  };
}
