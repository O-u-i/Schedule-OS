import { AppError } from "../../shared/errors";
import type { WorkNodeStatus } from "../worktree/types";

export const SCHEDULE_STATUSES = ["planned", "submitted", "cancelled"] as const;
export type ScheduleStatus = (typeof SCHEDULE_STATUSES)[number];
export type CheckInResult = "completed" | "missed";

export interface ScheduleCheckInItem {
  id: string;
  nodeId: string | null;
  nodeTitle: string;
  result: CheckInResult | null;
  recordedAt: string | null;
}

export interface ProjectSchedule {
  id: string;
  projectId: string;
  projectName: string;
  projectColor: string;
  projectType: "long_term" | "recurring";
  recurrenceTrackingMode: "node" | "checkin";
  projectCurrentProgress: number;
  workNodeId: string | null;
  workNodeTitle: string | null;
  scheduledDate: string;
  startProgress: number;
  targetProgress: number;
  actualProgress: number | null;
  actualSubmittedAt: string | null;
  note: string;
  status: ScheduleStatus;
  isRecurring: boolean;
  startNodeIds: string[];
  targetNodeIds: string[];
  actualNodeIds: string[];
  actualNodeStatuses: Record<string, WorkNodeStatus>;
  checkInItems: ScheduleCheckInItem[];
  createdAt: string;
  updatedAt: string;
}

export interface ScheduleDraft {
  projectId: string;
  recurrenceTrackingMode?: "node" | "checkin";
  scheduledDate: string;
  startProgress: number;
  targetProgress: number;
  note: string;
  workNodeId?: string | null;
  startNodeIds?: string[];
  targetNodeIds?: string[];
}

export interface ScheduleUpdateDraft {
  startProgress: number;
  targetProgress: number;
  note: string;
  startNodeIds: string[];
  targetNodeIds: string[];
}

export interface ScheduleNodeOption {
  id: string;
  title: string;
  status: "not_started" | "in_progress" | "completed" | "blocked" | "skipped";
  isOptional: boolean;
}

export function groupByScheduledDate<T extends { scheduledDate: string | null }>(items: readonly T[]) {
  const dates = new Map<string, T[]>();
  for (const item of items) {
    const date = item.scheduledDate;
    if (date === null) continue;
    const group = dates.get(date);
    if (group) group.push(item);
    else dates.set(date, [item]);
  }
  return dates;
}

export function isCivilDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  const parsed = new Date(year, month - 1, day);
  return (
    parsed.getFullYear() === year &&
    parsed.getMonth() === month - 1 &&
    parsed.getDate() === day
  );
}

export function validateProgress(value: number, label = "进度"): number {
  if (!Number.isInteger(value) || value < 0 || value > 100) {
    throw new AppError(`${label}必须是 0–100 的整数。`);
  }
  return value;
}

export function normalizeScheduleDraft(draft: ScheduleDraft): ScheduleDraft {
  if (!draft.projectId) throw new AppError("请选择项目。");
  if (!isCivilDate(draft.scheduledDate)) throw new AppError("安排日期无效。");
  const startProgress = validateProgress(draft.startProgress, "起始进度");
  const targetProgress = validateProgress(draft.targetProgress, "目标进度");
  if (targetProgress < startProgress) {
    throw new AppError("目标进度不能低于起始进度。");
  }
  return { ...draft, startProgress, targetProgress, note: draft.note.trim() };
}

export function canSubmitActual(scheduledDate: string, today: string): boolean {
  return scheduledDate <= today;
}

export function validateActualProgress(value: number): number {
  return validateProgress(value, "实际进度");
}

export function isScheduleSnapshotStale(
  schedule: Pick<ProjectSchedule, "status" | "startProgress">,
  currentProgress: number
): boolean {
  return schedule.status === "planned" && schedule.startProgress !== currentProgress;
}
