import { projectRepository } from "../../infrastructure/database/projectRepository";
import { progressHistoryRepository } from "../../infrastructure/database/progressHistoryRepository";
export type { ProgressHistoryEntry } from "../../infrastructure/database/progressHistoryRepository";
import { projectScheduleRepository } from "../../infrastructure/database/projectScheduleRepository";
import { publishDataChanged } from "../../infrastructure/events/dataChangeBus";
import { todayKey } from "../../shared/dates";
import { normalizeProjectDraft, type ProjectDraft } from "./domain";

export const projectService = {
  async list() {
    const today = todayKey();
    await projectScheduleRepository.listRange(today, today);
    return projectRepository.list();
  },
  listArchived: projectRepository.listArchived,
  get: projectRepository.get,
  listHistory: progressHistoryRepository.listForProject,

  async save(draft: ProjectDraft, id?: string): Promise<string> {
    const input = normalizeProjectDraft(draft);
    const savedId = id ?? (await projectRepository.create(input));
    if (id) await projectRepository.update(id, input);
    await publishDataChanged("project", savedId);
    return savedId;
  },

  async archive(id: string): Promise<void> {
    await projectRepository.archive(id);
    await publishDataChanged("project", id);
  },

  async restore(id: string): Promise<void> {
    await projectRepository.restore(id);
    await publishDataChanged("project", id);
  },

  async setProgressMode(id: string, mode: "average" | "weighted"): Promise<void> {
    await projectRepository.setProgressMode(id, mode);
    await publishDataChanged("progress", id);
  }
};
