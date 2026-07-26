import { AppError } from "../../shared/errors";
import { parseLocalDate } from "../../shared/dates";

export type TaskStatus = "todo" | "in_progress" | "completed";

export interface Task {
  id: string;
  title: string;
  description: string;
  taskDate: string;
  startTime: string | null;
  endTime: string | null;
  status: TaskStatus;
  progress: number;
  projectId: string | null;
  projectName: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface TaskDraft {
  title: string;
  description: string;
  taskDate: string;
  startTime: string;
  endTime: string;
  status: TaskStatus;
  progress: number;
  projectId: string;
}

export interface TaskInput {
  title: string;
  description: string;
  taskDate: string;
  startTime: string | null;
  endTime: string | null;
  status: TaskStatus;
  progress: number;
  projectId: string | null;
}

const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

export function normalizeTaskDraft(draft: TaskDraft): TaskInput {
  const title = draft.title.trim();
  if (!title) {
    throw new AppError("请输入任务标题。");
  }

  try {
    parseLocalDate(draft.taskDate);
  } catch {
    throw new AppError("请选择有效的任务日期。");
  }

  const hasStart = Boolean(draft.startTime);
  const hasEnd = Boolean(draft.endTime);
  if (hasStart !== hasEnd) {
    throw new AppError("开始时间和结束时间必须同时填写。");
  }
  if (
    hasStart &&
    (!TIME_PATTERN.test(draft.startTime) ||
      !TIME_PATTERN.test(draft.endTime) ||
      draft.endTime <= draft.startTime)
  ) {
    throw new AppError("结束时间必须晚于开始时间，且任务不能跨午夜。");
  }

  if (!Number.isInteger(draft.progress) || draft.progress < 0 || draft.progress > 100) {
    throw new AppError("任务进度必须是 0 到 100 的整数。");
  }

  let status = draft.status;
  let progress = draft.progress;
  if (status === "todo") {
    progress = 0;
  } else if (status === "completed") {
    progress = 100;
  } else if (progress === 100) {
    status = "completed";
  }

  return {
    title,
    description: draft.description.trim(),
    taskDate: draft.taskDate,
    startTime: hasStart ? draft.startTime : null,
    endTime: hasEnd ? draft.endTime : null,
    status,
    progress,
    projectId: draft.projectId || null
  };
}

export function draftFromTask(task: Task): TaskDraft {
  return {
    title: task.title,
    description: task.description,
    taskDate: task.taskDate,
    startTime: task.startTime ?? "",
    endTime: task.endTime ?? "",
    status: task.status,
    progress: task.progress,
    projectId: task.projectId ?? ""
  };
}

export function completeTaskInput(task: Task): TaskInput {
  return {
    title: task.title,
    description: task.description,
    taskDate: task.taskDate,
    startTime: task.startTime,
    endTime: task.endTime,
    status: "completed",
    progress: 100,
    projectId: task.projectId
  };
}

export function groupTodayTasks(tasks: Task[], today: string) {
  return {
    overdue: tasks.filter((task) => task.taskDate < today && task.status !== "completed"),
    pending: tasks.filter((task) => task.taskDate === today && task.status !== "completed"),
    completed: tasks.filter((task) => task.taskDate === today && task.status === "completed")
  };
}

