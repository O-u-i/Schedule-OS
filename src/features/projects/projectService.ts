import { projectRepository } from "../../infrastructure/database/projectRepository";
import { publishDataChanged } from "../../infrastructure/events/dataChangeBus";
import { normalizeProjectDraft, type ProjectDraft } from "./domain";

export const projectService = {
  list: projectRepository.list,
  listArchived: projectRepository.listArchived,
  get: projectRepository.get,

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

  async setProgressMode(id: string, mode: "average" | "weighted"): Promise<void> {
    await projectRepository.setProgressMode(id, mode);
    await publishDataChanged("progress", id);
  }
};
