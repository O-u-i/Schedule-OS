import { useMemo, useState, type FormEvent } from "react";
import type { Project } from "../../projects/domain";
import { Modal } from "../../../shared/components/Modal";
import { formatChineseDate, todayKey } from "../../../shared/dates";
import { toErrorMessage } from "../../../shared/errors";
import type { ProjectSchedule, ScheduleDraft } from "../domain";
import { isScheduleSnapshotStale } from "../domain";
import { scheduleService } from "../scheduleService";

interface ScheduleEditorProps {
  project: Project;
  scheduledDate: string;
  schedule?: ProjectSchedule;
  onClose: () => void;
  onSaved: () => Promise<void> | void;
}

export function ScheduleEditor({
  project,
  scheduledDate,
  schedule,
  onClose,
  onSaved
}: ScheduleEditorProps) {
  const [draft, setDraft] = useState<ScheduleDraft>({
    projectId: project.id,
    scheduledDate,
    startProgress: schedule?.startProgress ?? project.currentProgress,
    targetProgress: schedule?.targetProgress ?? project.currentProgress,
    note: schedule?.note ?? ""
  });
  const [actual, setActual] = useState(
    String(schedule?.actualProgress ?? schedule?.targetProgress ?? project.currentProgress)
  );
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const stale = useMemo(
    () => Boolean(schedule && isScheduleSnapshotStale(schedule, project.currentProgress)),
    [project.currentProgress, schedule]
  );
  const canSubmit = scheduledDate <= todayKey() && schedule?.status !== "cancelled";

  const save = async (event: FormEvent) => {
    event.preventDefault();
    setBusy("save");
    setError("");
    try {
      if (schedule) {
        await scheduleService.update(schedule.id, {
          startProgress: draft.startProgress,
          targetProgress: draft.targetProgress,
          note: draft.note
        });
      } else {
        await scheduleService.create(draft);
      }
      await onSaved();
      onClose();
    } catch (cause) {
      setError(toErrorMessage(cause));
    } finally {
      setBusy("");
    }
  };

  const submitActual = async () => {
    if (!schedule) return;
    setBusy("actual");
    setError("");
    try {
      await scheduleService.submitActual(schedule.id, scheduledDate, Number(actual));
      await onSaved();
      onClose();
    } catch (cause) {
      setError(toErrorMessage(cause));
    } finally {
      setBusy("");
    }
  };

  const cancelSchedule = async () => {
    if (!schedule || !window.confirm("确定取消这条安排吗？历史进度记录会保留。")) return;
    setBusy("cancel");
    setError("");
    try {
      await scheduleService.cancel(schedule.id);
      await onSaved();
      onClose();
    } catch (cause) {
      setError(toErrorMessage(cause));
    } finally {
      setBusy("");
    }
  };

  const reactivate = async () => {
    if (!schedule) return;
    setBusy("reactivate");
    setError("");
    try {
      await scheduleService.reactivate(schedule.id, {
        startProgress: draft.startProgress,
        targetProgress: draft.targetProgress,
        note: draft.note
      });
      await onSaved();
      onClose();
    } catch (cause) {
      setError(toErrorMessage(cause));
    } finally {
      setBusy("");
    }
  };

  return (
    <Modal title={schedule ? "安排详情" : "设置阶段目标"} onClose={onClose}>
      <form className="form" onSubmit={save}>
        <div className={`schedule-editor__project project-card--${project.color}`}>
          <span className={`project-dot project-dot--${project.color}`} />
          <div>
            <strong>{project.name}</strong>
            <span>{formatChineseDate(scheduledDate, true)}</span>
          </div>
          <b>当前 {project.currentProgress}%</b>
        </div>
        {stale && (
          <div className="inline-warning">
            当前项目进度已变为 {project.currentProgress}%，此安排仍保留原起始快照。
            你可以手动校正。
          </div>
        )}
        <div className="form__grid">
          <label className="field">
            <span>起始进度 *</span>
            <input
              type="number"
              min={0}
              max={100}
              value={draft.startProgress}
              disabled={schedule?.status === "submitted"}
              onChange={(event) =>
                setDraft({ ...draft, startProgress: Number(event.target.value) })
              }
            />
          </label>
          <label className="field">
            <span>目标进度 *</span>
            <input
              type="number"
              min={0}
              max={100}
              value={draft.targetProgress}
              disabled={schedule?.status === "submitted"}
              onChange={(event) =>
                setDraft({ ...draft, targetProgress: Number(event.target.value) })
              }
            />
          </label>
        </div>
        <label className="field field--full">
          <span>备注</span>
          <textarea
            rows={3}
            value={draft.note}
            disabled={schedule?.status === "submitted"}
            onChange={(event) => setDraft({ ...draft, note: event.target.value })}
            placeholder="这一天准备推进到什么程度？"
          />
        </label>

        {schedule && (
          <section className="actual-submit">
            <div>
              <strong>提交实际进度</strong>
              <span>{canSubmit ? "可低于或高于目标，提交后同步项目卡片。" : "到安排日期当天才能提交。"}</span>
            </div>
            <div className="actual-submit__controls">
              <input
                aria-label="实际进度"
                type="number"
                min={0}
                max={100}
                value={actual}
                disabled={!canSubmit}
                onChange={(event) => setActual(event.target.value)}
              />
              <button
                type="button"
                className="button button--primary"
                disabled={!canSubmit || Boolean(busy)}
                onClick={() => void submitActual()}
              >
                {busy === "actual" ? "提交中…" : schedule.status === "submitted" ? "更新实际进度" : "提交"}
              </button>
            </div>
          </section>
        )}

        {error && <div className="form-error" role="alert">{error}</div>}
        <footer className="form__actions form__actions--spread">
          <div>
            {schedule && schedule.status !== "cancelled" && (
              <button
                type="button"
                className="button button--danger-ghost"
                disabled={Boolean(busy)}
                onClick={() => void cancelSchedule()}
              >
                取消安排
              </button>
            )}
          </div>
          <div className="button-row">
            <button type="button" className="button button--ghost" onClick={onClose}>关闭</button>
            {schedule?.status !== "submitted" && schedule?.status !== "cancelled" && (
              <button type="submit" className="button button--primary" disabled={Boolean(busy)}>
                {busy === "save" ? "保存中…" : "保存安排"}
              </button>
            )}
            {schedule?.status === "cancelled" && (
              <button type="button" className="button button--primary" disabled={Boolean(busy)} onClick={() => void reactivate()}>
                {busy === "reactivate" ? "恢复中…" : "恢复这条安排"}
              </button>
            )}
          </div>
        </footer>
      </form>
    </Modal>
  );
}
