import { projectScheduleRepository } from "../../infrastructure/database/projectScheduleRepository";
import { publishDataChanged } from "../../infrastructure/events/dataChangeBus";
import { todayKey } from "../../shared/dates";
import { AppError } from "../../shared/errors";
import {
  canSubmitActual,
  normalizeScheduleDraft,
  validateActualProgress,
  type ScheduleDraft,
  type ScheduleUpdateDraft
} from "./domain";

export const scheduleService = {
  listRange: projectScheduleRepository.listRange,
  listToday: projectScheduleRepository.listToday,
  get: projectScheduleRepository.get,

  async prepareDrop(projectId: string, scheduledDate: string) {
    return projectScheduleRepository.findByProjectDate(projectId, scheduledDate);
  },

  async create(draft: ScheduleDraft): Promise<string> {
    const input = normalizeScheduleDraft(draft);
    const existing = await projectScheduleRepository.findByProjectDate(
      input.projectId,
      input.scheduledDate
    );
    if (existing) return existing.id;
    const id = await projectScheduleRepository.create(input);
    await publishDataChanged("schedule", id);
    return id;
  },

  async update(id: string, draft: ScheduleUpdateDraft): Promise<void> {
    const normalized = normalizeScheduleDraft({ ...draft, projectId: "existing", scheduledDate: "2000-01-01" });
    await projectScheduleRepository.update(id, {
      startProgress: normalized.startProgress,
      targetProgress: normalized.targetProgress,
      note: normalized.note
    });
    await publishDataChanged("schedule", id);
  },

  async submitActual(id: string, scheduledDate: string, progress: number): Promise<void> {
    if (!canSubmitActual(scheduledDate, todayKey())) {
      throw new AppError("未来日期的安排暂时不能提交实际进度。");
    }
    await projectScheduleRepository.submitActual(id, validateActualProgress(progress));
    await publishDataChanged("progress", id);
  },

  async cancel(id: string): Promise<void> {
    await projectScheduleRepository.cancel(id);
    await publishDataChanged("schedule", id);
  },

  async reactivate(id: string, draft: ScheduleUpdateDraft): Promise<void> {
    const normalized = normalizeScheduleDraft({
      ...draft,
      projectId: "existing",
      scheduledDate: "2000-01-01"
    });
    await projectScheduleRepository.reactivate(id, {
      startProgress: normalized.startProgress,
      targetProgress: normalized.targetProgress,
      note: normalized.note
    });
    await publishDataChanged("schedule", id);
  }
};
