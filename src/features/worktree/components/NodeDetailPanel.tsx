import { useI18n } from "../../../shared/i18n";
import { useEffect, useState, type FormEvent } from "react";
import type { Project } from "../../projects/domain";
import { NODE_STATUSES, type WorkNode, type WorkNodeDraft, type WorkNodeStatus } from "../types";
import { workTreeService } from "../workTreeService";
import { toErrorMessage } from "../../../shared/errors";
import { WorkspaceIcon } from "./WorkspaceIcon";

interface Props {
  project: Project;
  node: WorkNode | null;
  busy: boolean;
  onSave: (draft: WorkNodeDraft) => Promise<void>;
  onDelete: () => Promise<void>;
  onDuplicate: () => Promise<void>;
  onSchedule: (date: string) => Promise<void>;
  onProgressMode: (mode: Project["progressMode"]) => Promise<void>;
  onEditProject: () => void;
  onArchive: () => Promise<void>;
  onReset: () => Promise<void>;
  onClose?: () => void;
  onDirtyChange?: (dirty: boolean) => void;
  locked?: boolean;
}

function toDraft(node: WorkNode): WorkNodeDraft {
  return { title: node.title, description: node.description, status: node.status, weight: node.weight,
    includeInProgress: node.nodeType === "container" ? false : node.includeInProgress,
    isOptional: node.isOptional, nodeType: node.nodeType, positionX: node.positionX, positionY: node.positionY,
    width: node.width, height: node.height, deadline: node.deadline };
}

function contentSignature(node: WorkNodeDraft): string {
  const { title, description, status, weight, includeInProgress, isOptional, nodeType, deadline } = node;
  return JSON.stringify([title, description, status, weight, includeInProgress, isOptional, nodeType, deadline]);
}

export function NodeDetailPanel(props: Props) {
  const { t } = useI18n();
  const [editor, setEditor] = useState(() => props.node
    ? { id: props.node.id, draft: toDraft(props.node), baseline: contentSignature(toDraft(props.node)), conflict: false }
    : null);
  const draft = editor?.draft ?? null;
  const setDraft = (next: WorkNodeDraft) => setEditor((current) => current ? { ...current, draft: next } : current);
  const dirty = Boolean(editor && contentSignature(editor.draft) !== editor.baseline);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [scheduleDate, setScheduleDate] = useState("");
  const isCheckInMode = props.project.projectType === "recurring"
    && props.project.recurrenceTrackingMode === "checkin";
  const isContainer = props.node?.nodeType === "container";
  const availableStatuses = isCheckInMode
    ? NODE_STATUSES.filter((status) => status === "not_started" || status === "in_progress")
    : NODE_STATUSES;

  useEffect(() => {
    const node = props.node;
    setEditor((current) => {
      if (!node) return null;
      const next = toDraft(node), baseline = contentSignature(next);
      if (current?.id === node.id && contentSignature(current.draft) !== current.baseline) {
        return { ...current, conflict: current.baseline !== baseline };
      }
      return { id: node.id, draft: next, baseline, conflict: false };
    });
  }, [props.node]);

  const onDirtyChange = props.onDirtyChange;
  useEffect(() => { onDirtyChange?.(dirty); }, [dirty, onDirtyChange]);
  useEffect(() => { setScheduleDate(props.node?.scheduledDate ?? ""); }, [props.node?.id, props.node?.scheduledDate]);
  useEffect(() => { setError(""); }, [props.node?.id]);

  const perform = async (action: () => Promise<void>) => {
    setError(""); setSaving(true);
    try { await action(); return true; }
    catch (cause) { setError(toErrorMessage(cause)); return false; }
    finally { setSaving(false); }
  };
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!draft || !props.node || editor?.conflict) return;
    const latest = props.node;
    const submitted = { ...draft, positionX: latest.positionX, positionY: latest.positionY,
      width: latest.width, height: latest.height, includeInProgress: isContainer ? false : draft.includeInProgress };
    if (await perform(() => props.onSave(submitted))) {
      setEditor((current) => current?.id === latest.id
        ? { ...current, baseline: contentSignature(submitted), conflict: false } : current);
    }
  };

  return (
    <aside className="node-panel" aria-label={t("工作树详情")}>
      <header className="workspace-inspector__header"><span>{props.node ? t("节点检查器") : t("项目检查器")}</span>
        {props.onClose && <button className="workspace-icon-button" aria-label={t("关闭详情")} onClick={props.onClose}><WorkspaceIcon name="close" /></button>}
      </header>
      {error && <div className="state-card state-card--error" role="alert">{t(error)}</div>}
      {draft && props.node ? (
        <form onSubmit={submit} className="form node-panel__form">
          <div className="section-heading">
            <div><span className="eyebrow">{t("节点详情")}</span><h2>{t("编辑节点")}</h2></div>
          </div>
          <label className="field">
            <span>{t("标题")}</span>
            <input value={draft.title} onChange={(event) => setDraft({ ...draft, title: event.target.value })} />
          </label>
          <label className="field">
            <span>{t("描述")}</span>
            <textarea rows={3} value={draft.description} onChange={(event) => setDraft({ ...draft, description: event.target.value })} />
          </label>
          <label className="field">
            <span>{t("状态")}</span>
            <select
              value={draft.status}
              onChange={(event) => setDraft({ ...draft, status: event.target.value as WorkNodeStatus })}
            >
              {availableStatuses.map((status) => (
                <option key={status} value={status}>{t(workTreeService.statusLabel(status))}</option>
              ))}
            </select>
          </label>
          <div className="form__grid">
            {!isCheckInMode && <label className="field">
              <span>{t("权重")}</span>
              <input type="number" min={1} step={1} value={draft.weight} onChange={(event) => setDraft({ ...draft, weight: Number(event.target.value) })} />
            </label>}
            <label className="field">
              <span>{t("截止日期")}</span>
              <input type="date" value={draft.deadline ?? ""} onChange={(event) => setDraft({ ...draft, deadline: event.target.value || null })} />
            </label>
          </div>
          {!isCheckInMode && !isContainer && <label className="check-row">
            <input type="checkbox" checked={draft.includeInProgress} onChange={(event) => setDraft({ ...draft, includeInProgress: event.target.checked })} />
            {t("计入项目进度")}</label>}
          {!isCheckInMode && <label className="check-row">
            <input type="checkbox" checked={draft.isOptional} onChange={(event) => setDraft({ ...draft, isOptional: event.target.checked })} />
            {t("可选节点")}</label>}
          {isCheckInMode && <small>{t("每日完成结果在安排区记录；工作树状态只表示该打卡事项是否已经开始执行。")}</small>}
          {isContainer && <small>{t("这是计划分组，不计入项目进度，也不能安排为日历行动。请在目标大纲中管理层级。")}</small>}
          {editor?.conflict && <div className="state-card" role="alert">{t("此节点已在其他位置更新。草稿已保留，请先读取最新内容。")}<button type="button" className="button button--soft" onClick={() => {
              if (!props.node) return;
              const next = toDraft(props.node);
              setEditor({ id: props.node.id, draft: next, baseline: contentSignature(next), conflict: false });
            }}>{t("读取最新内容")}</button>
          </div>}
          <button className="button button--primary" disabled={props.busy || saving || editor?.conflict}>{t("保存节点")}</button>
          <div className="button-row">
            <button type="button" className="button button--ghost" disabled={props.busy || saving || props.locked} onClick={() => void perform(props.onDuplicate)}>{t("复制")}</button>
            <button type="button" className="button button--danger-ghost" disabled={props.busy || saving || props.locked} onClick={() => void perform(props.onDelete)}>{t("删除")}</button>
          </div>
          {!isCheckInMode && !isContainer && <><hr />
          <label className="field">
            <span>{t("安排到日历")}</span>
            <input type="date" value={scheduleDate} onChange={(event) => setScheduleDate(event.target.value)} />
          </label>
          <button type="button" className="button button--soft" disabled={!scheduleDate || saving || props.busy} onClick={() => void perform(() => props.onSchedule(scheduleDate))}>
            {props.node.scheduledDate ? t("更新安排关联") : t("创建节点安排")}
          </button>
          <small>{t("同一项目同一天仍只保留一条安排。")}</small>
          </>}
        </form>
      ) : (
        <div className="node-panel__project">
          <span className="eyebrow">{t("项目设置")}</span>
          <h2>{props.project.name}</h2>
          <p>{props.project.description || t("尚未填写项目说明。")}</p>
          {!isCheckInMode && <label className="field">
            <span>{t("进度模式")}</span>
            <select value={props.project.progressMode} disabled={saving || props.busy} onChange={(event) => void perform(() => props.onProgressMode(event.target.value as Project["progressMode"]))}>
              <option value="average">{t("平均节点")}</option>
              <option value="weighted">{t("节点权重")}</option>
            </select>
          </label>}
          <p>{isCheckInMode ? t("累计打卡率") : t("当前自动进度")}：<strong>{props.project.currentProgress}%</strong></p>
          <button className="button button--soft" onClick={props.onEditProject}>{t("编辑项目名称与说明")}</button>
          <details className="workspace-danger-zone"><summary>{t("项目管理")}</summary>
          <button className="button button--ghost" disabled={saving || props.busy} onClick={() => void perform(props.onArchive)}>{t("归档整个项目")}</button>
          <button className="button button--danger-ghost" disabled={saving || props.busy || props.locked} onClick={() => void perform(props.onReset)}>{t("仅重置工作树")}</button>
          </details>
        </div>
      )}
    </aside>
  );
}
