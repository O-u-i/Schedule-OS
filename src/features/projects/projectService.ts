import { projectRepository } from "../../infrastructure/database/projectRepository";
import { normalizeProjectDraft, type ProjectDraft } from "./domain";

export const projectService = {
  list: projectRepository.list,
  get: projectRepository.get,
  delete: projectRepository.delete,

  async save(draft: ProjectDraft, id?: string): Promise<void> {
    const input = normalizeProjectDraft(draft);
    if (id) await projectRepository.update(id, input);
    else await projectRepository.create(input);
  }
};

