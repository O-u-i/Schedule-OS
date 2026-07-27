import { useEffect, useState, type CSSProperties, type FormEvent } from "react";
import type { Project } from "../../projects/domain";
import { Modal } from "../../../shared/components/Modal";
import { formatChineseDate, todayKey } from "../../../shared/dates";
import { toErrorMessage } from "../../../shared/errors";
import type { ProjectSchedule, ScheduleDraft, ScheduleNodeOption } from "../domain";
import { scheduleService } from "../scheduleService";

interface ScheduleEditorProps {
  project: Project;
  scheduledDate: string;
  schedule?: ProjectSchedule;
  suggestedStartNodeIds?: string[];
  onClose: () => void;
  onSaved: () => Promise<void> | void;
}

export function ScheduleEditor({
  project,
  scheduledDate,
  schedule,
  suggestedStartNodeIds,
  onClose,
  onSaved
}: ScheduleEditorProps) {
  const [draft, setDraft] = useState<ScheduleDraft>({
    projectId: project.id,
    scheduledDate,
    startProgress: schedule?.startProgress ?? project.currentProgress,
    targetProgress: schedule?.targetProgress ?? project.currentProgress,
    note: schedule?.note ?? "",
    startNodeIds: schedule?.startNodeIds ?? suggestedStartNodeIds ?? [],
    targetNodeIds: schedule?.targetNodeIds ?? []
  });
  const [nodes, setNodes] = useState<ScheduleNodeOption[]>([]);
  const [actualNodeIds, setActualNodeIds] = useState<string[]>(
    schedule?.actualNodeIds.length ? schedule.actualNodeIds : schedule?.targetNodeIds ?? []
  );
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const canSubmit = scheduledDate <= todayKey() && schedule?.status !== "cancelled";
  const startNodeIds = schedule?.startNodeIds ?? draft.startNodeIds ?? [];
  const targetNodeIds = draft.targetNodeIds ?? [];
  const startCount = new Set(startNodeIds).size;
  const targetPosition = new Set([...startNodeIds, ...targetNodeIds]).size;
  const actualPosition = new Set([...startNodeIds, ...actualNodeIds]).size;

  useEffect(() => {
    void scheduleService.listProjectNodes(project.id)
      .then(setNodes)
      .catch((cause) => setError(toErrorMessage(cause)));
  }, [project.id]);

  const toggleNode = (
    ids: string[],
    id: string,
    setter: (next: string[]) => void
  ) => setter(ids.includes(id) ? ids.filter((value) => value !== id) : [...ids, id]);

  const save = async (event: FormEvent) => {
    event.preventDefault();
    setBusy("save");
    setError("");
    try {
      if (schedule) {
        await scheduleService.update(schedule.id, {
          startProgress: draft.startProgress,
          targetProgress: draft.targetProgress,
          note: draft.note,
          targetNodeIds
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
      await scheduleService.submitActual(schedule.id, scheduledDate, actualNodeIds);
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
        note: draft.note,
        targetNodeIds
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
        <div
          className={`schedule-editor__project project-card--${project.color}`}
          style={{ "--project-color": project.customColor } as CSSProperties}
        >
          <span className={`project-dot project-dot--${project.color}`} />
          <div>
            <strong>{project.name}</strong>
            <span>{formatChineseDate(scheduledDate, true)}</span>
          </div>
          <b>当前 {project.currentProgress}%</b>
        </div>
        {!schedule && (
          <div className="schedule-inheritance-note">
            起始位置自动继承上一安排日实际完成的节点集合；并行和跳序节点会按具体节点记录，不按虚假的线性序号计算。
          </div>
        )}
        <div className="node-milestone-summary">
          <div><span>起始位置</span><strong>{startCount} / {nodes.length} 节点</strong></div>
          <div><span>目标位置</span><strong>{targetPosition} / {nodes.length} 节点</strong></div>
          {schedule && <div><span>实际位置</span><strong>{actualPosition} / {nodes.length} 节点</strong></div>}
        </div>
        <fieldset className="node-checklist" disabled={schedule?.status === "submitted"}>
          <legend>今日目标节点（可多选，支持并行分支）</legend>
          {nodes.length === 0 && <p>工作树还没有可安排节点，请先在工作树创建节点。</p>}
          {nodes.map((node) => (
            <label key={node.id}>
              <input
                type="checkbox"
                checked={targetNodeIds.includes(node.id)}
                disabled={startNodeIds.includes(node.id)}
                onChange={() => toggleNode(targetNodeIds, node.id, (next) =>
                  setDraft({ ...draft, targetNodeIds: next })
                )}
              />
              <span>{node.title}</span>
              <small>
                {startNodeIds.includes(node.id)
                  ? "起始时已完成"
                  : node.isOptional ? "可选" : "待推进"}
              </small>
            </label>
          ))}
        </fieldset>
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
          <section className="actual-node-submit">
            <div className="actual-node-submit__heading">
              <div><strong>今日实际完成节点</strong><span>{canSubmit ? "可少于目标，也可勾选额外完成的并行节点。" : "到安排日期当天才能提交。"}</span></div>
              <button
                type="button"
                className="button button--primary"
                disabled={!canSubmit || Boolean(busy)}
                onClick={() => void submitActual()}
              >
                {busy === "actual" ? "提交中…" : schedule.status === "submitted" ? "更新实际节点" : "提交实际节点"}
              </button>
            </div>
            <fieldset className="node-checklist" disabled={!canSubmit}>
              {nodes.map((node) => (
                <label key={node.id}>
                  <input
                    type="checkbox"
                    checked={actualNodeIds.includes(node.id)}
                    disabled={startNodeIds.includes(node.id)}
                    onChange={() => toggleNode(actualNodeIds, node.id, setActualNodeIds)}
                  />
                  <span>{node.title}</span>
                  <small>{targetNodeIds.includes(node.id) ? "今日目标" : "额外完成"}</small>
                </label>
              ))}
            </fieldset>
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
