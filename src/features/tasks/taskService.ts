import { taskRepository } from "../../infrastructure/database/taskRepository";
import {
  completeTaskInput,
  normalizeTaskDraft,
  type Task,
  type TaskDraft
} from "./domain";

export const taskService = {
  listTodayAndOverdue: taskRepository.listTodayAndOverdue,
  listBetween: taskRepository.listBetween,
  listByProject: taskRepository.listByProject,

  async save(draft: TaskDraft, id?: string): Promise<void> {
    const input = normalizeTaskDraft(draft);
    if (id) await taskRepository.update(id, input);
    else await taskRepository.create(input);
  },

  async complete(task: Task): Promise<void> {
    await taskRepository.update(task.id, completeTaskInput(task));
  },

  delete: taskRepository.delete
};

