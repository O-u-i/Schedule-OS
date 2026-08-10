import { useEffect, useState, type CSSProperties, type FormEvent } from "react";
import type { Project } from "../../projects/domain";
import { Modal } from "../../../shared/components/Modal";
import { formatChineseDate, todayKey } from "../../../shared/dates";
import { toErrorMessage } from "../../../shared/errors";
import type { CheckInResult, ProjectSchedule, ScheduleDraft, ScheduleNodeOption } from "../domain";
import { scheduleService } from "../scheduleService";
import type { WorkNodeStatus } from "../../worktree/types";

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
  const inheritedStartNodeIds = schedule?.status !== "submitted"
    ? suggestedStartNodeIds ?? schedule?.startNodeIds ?? []
    : schedule?.startNodeIds ?? suggestedStartNodeIds ?? [];
  const [draft, setDraft] = useState<ScheduleDraft>({
    projectId: project.id,
    recurrenceTrackingMode: project.recurrenceTrackingMode,
    scheduledDate,
    startProgress: schedule?.startProgress ?? project.currentProgress,
    targetProgress: schedule?.targetProgress ?? project.currentProgress,
    note: schedule?.note ?? "",
    startNodeIds: inheritedStartNodeIds,
    targetNodeIds: schedule?.targetNodeIds ?? []
  });
  const [nodes, setNodes] = useState<ScheduleNodeOption[]>([]);
  const [actualNodeStatuses, setActualNodeStatuses] = useState<Record<string, WorkNodeStatus>>(
    schedule?.actualNodeStatuses ?? {}
  );
  const [checkInResults, setCheckInResults] = useState<Record<string, CheckInResult | null>>(
    Object.fromEntries(schedule?.checkInItems.map((item) => [item.id, item.result]) ?? [])
  );
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const canSubmit = scheduledDate <= todayKey() && schedule?.status !== "cancelled";
  const isCheckInMode = project.projectType === "recurring"
    && project.recurrenceTrackingMode === "checkin";
  const startNodeIds = draft.startNodeIds ?? [];
  const targetNodeIds = draft.targetNodeIds ?? [];
  const actualNodeIds = nodes
    .filter((node) => actualNodeStatuses[node.id] === "completed")
    .map((node) => node.id);
  const startCount = new Set(startNodeIds).size;
  const targetPosition = new Set([...startNodeIds, ...targetNodeIds]).size;
  const actualPosition = new Set([...startNodeIds, ...actualNodeIds]).size;

  useEffect(() => {
    void scheduleService.listProjectNodes(project.id)
      .then((nextNodes) => {
        setNodes(nextNodes);
        setActualNodeStatuses((current) => Object.fromEntries(
          nextNodes.map((node) => [node.id, current[node.id] ?? node.status])
        ));
      })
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
          startNodeIds,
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
      await scheduleService.submitActual(schedule.id, scheduledDate, actualNodeStatuses);
      await onSaved();
      onClose();
    } catch (cause) {
      setError(toErrorMessage(cause));
    } finally {
      setBusy("");
    }
  };

  const submitCheckIns = async () => {
    if (!schedule) return;
    setBusy("checkin");
    setError("");
    try {
      await scheduleService.submitCheckIns(schedule.id, scheduledDate, checkInResults);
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
        startNodeIds,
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

  const resetProgress = async () => {
    if (!window.confirm("将该项目全部工作树节点设为“未开始”，并把项目进度清零？历史安排会保留。")) return;
    setBusy("reset");
    setError("");
    try {
      await scheduleService.resetProjectProgress(project.id);
      await onSaved();
      onClose();
    } catch (cause) {
      setError(toErrorMessage(cause));
    } finally {
      setBusy("");
    }
  };

  return (
    <Modal title={schedule ? "安排详情" : isCheckInMode ? "创建打卡安排" : "设置阶段目标"} onClose={onClose}>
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
          <b>{isCheckInMode ? "累计打卡率" : "当前"} {project.currentProgress}%</b>
        </div>
        {!isCheckInMode && schedule?.status !== "submitted" && (
          <div className="schedule-inheritance-note">
            起始位置取该日期之前最近一次已提交安排的完整完成节点快照；前序结果变化后会在打开或保存时重新推导。
          </div>
        )}
        {!isCheckInMode && <div className="node-milestone-summary">
          <div><span>起始位置</span><strong>{startCount} / {nodes.length} 节点</strong></div>
          <div><span>目标位置</span><strong>{targetPosition} / {nodes.length} 节点</strong></div>
          {schedule && <div><span>实际位置</span><strong>{actualPosition} / {nodes.length} 节点</strong></div>}
        </div>}
        {!isCheckInMode && <fieldset className="node-checklist" disabled={schedule?.status === "submitted"}>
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
        </fieldset>}
        {!isCheckInMode && <label className="field field--full">
          <span>备注</span>
          <textarea
            rows={3}
            value={draft.note}
            disabled={schedule?.status === "submitted"}
            onChange={(event) => setDraft({ ...draft, note: event.target.value })}
            placeholder="这一天准备推进到什么程度？"
          />
        </label>}

        {isCheckInMode && schedule && (
          <section className="actual-node-submit checkin-submit">
            <div className="actual-node-submit__heading">
              <div>
                <strong>{scheduledDate === todayKey() ? "今天是否打卡完成" : "该日是否打卡完成"}</strong>
                <span>
                  {canSubmit
                    ? "逐项记录完成、未完成或保留未记录；所有到期项都会计入累计打卡率。"
                    : "未来日期暂时不能提交打卡结果。"}
                </span>
              </div>
              <button
                type="button"
                className="button button--primary"
                disabled={!canSubmit || schedule.checkInItems.length === 0 || Boolean(busy)}
                onClick={() => void submitCheckIns()}
              >
                {busy === "checkin" ? "提交中…" : schedule.status === "submitted" ? "更新打卡" : "保存打卡"}
              </button>
            </div>
            {schedule.checkInItems.length === 0 ? (
              <p className="checkin-empty">工作树还没有打卡节点，请先创建需要定时打卡的节点。</p>
            ) : (
              <fieldset className="checkin-list" disabled={!canSubmit || Boolean(busy)}>
                {schedule.checkInItems.map((item) => (
                  <div key={item.id} className="checkin-row">
                    <span>{item.nodeTitle}</span>
                    <div className="checkin-result-options" role="group" aria-label={`${item.nodeTitle}打卡结果`}>
                      {([
                        [null, "未记录"],
                        ["completed", scheduledDate === todayKey() ? "今天已完成" : "该日已完成"],
                        ["missed", scheduledDate === todayKey() ? "今天未完成" : "该日未完成"]
                      ] as const).map(([value, label]) => (
                        <button
                          key={value ?? "unrecorded"}
                          type="button"
                          className={checkInResults[item.id] === value ? "is-selected" : ""}
                          onClick={() => setCheckInResults({ ...checkInResults, [item.id]: value })}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
              </fieldset>
            )}
          </section>
        )}
        {isCheckInMode && !schedule && (
          <div className="schedule-inheritance-note">
            将在这一天创建包含当前 {nodes.length} 个打卡节点的安排；创建后即可记录各节点是否完成。
          </div>
        )}

        {schedule && !isCheckInMode && (
          <section className="actual-node-submit">
            <div className="actual-node-submit__heading">
              <div><strong>今日结束时节点状态</strong><span>{canSubmit ? "这里与工作树双向同步，可设置未开始、进行中、已完成等状态。" : "到安排日期当天才能提交。"}</span></div>
              <button
                type="button"
                className="button button--primary"
                disabled={!canSubmit || Boolean(busy)}
                onClick={() => void submitActual()}
              >
                {busy === "actual" ? "提交中…" : schedule.status === "submitted" ? "更新节点状态" : "提交节点状态"}
              </button>
            </div>
            <fieldset className="node-checklist" disabled={!canSubmit}>
              {nodes.map((node) => (
                <label key={node.id} className="node-status-row">
                  <span>{node.title}</span>
                  <small>{targetNodeIds.includes(node.id) ? "今日目标" : "非今日目标"}</small>
                  <select
                    value={actualNodeStatuses[node.id] ?? node.status}
                    onChange={(event) => setActualNodeStatuses({
                      ...actualNodeStatuses,
                      [node.id]: event.target.value as WorkNodeStatus
                    })}
                    aria-label={`${node.title}状态`}
                  >
                    <option value="not_started">未开始</option>
                    <option value="in_progress">进行中</option>
                    <option value="completed">已完成</option>
                    <option value="blocked">阻塞</option>
                    <option value="skipped">已跳过</option>
                  </select>
                </label>
              ))}
            </fieldset>
          </section>
        )}

        {error && <div className="form-error" role="alert">{error}</div>}
        <footer className="form__actions form__actions--spread">
          <div className="button-row">
            {!isCheckInMode && <button
              type="button"
              className="button button--danger-ghost"
              disabled={Boolean(busy)}
              onClick={() => void resetProgress()}
            >
              {busy === "reset" ? "正在清零…" : "项目进度一键清零"}
            </button>}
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
            {!isCheckInMode && schedule?.status !== "submitted" && schedule?.status !== "cancelled" && (
              <button type="submit" className="button button--primary" disabled={Boolean(busy)}>
                {busy === "save" ? "保存中…" : "保存安排"}
              </button>
            )}
            {isCheckInMode && !schedule && (
              <button type="submit" className="button button--primary" disabled={Boolean(busy)}>
                {busy === "save" ? "创建中…" : "创建打卡安排"}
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
