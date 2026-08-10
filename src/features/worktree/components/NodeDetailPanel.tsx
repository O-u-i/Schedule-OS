import { useEffect, useState, type FormEvent } from "react";
import type { Project } from "../../projects/domain";
import { NODE_STATUSES, type WorkNode, type WorkNodeDraft, type WorkNodeStatus } from "../types";
import { workTreeService } from "../workTreeService";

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
}

export function NodeDetailPanel(props: Props) {
  const [draft, setDraft] = useState<WorkNodeDraft | null>(null);
  const [scheduleDate, setScheduleDate] = useState("");
  const isCheckInMode = props.project.projectType === "recurring"
    && props.project.recurrenceTrackingMode === "checkin";
  const availableStatuses = isCheckInMode
    ? NODE_STATUSES.filter((status) => status === "not_started" || status === "in_progress")
    : NODE_STATUSES;

  useEffect(() => {
    setDraft(
      props.node
        ? {
            title: props.node.title,
            description: props.node.description,
            status: props.node.status,
            weight: props.node.weight,
            includeInProgress: props.node.includeInProgress,
            isOptional: props.node.isOptional,
            nodeType: props.node.nodeType,
            positionX: props.node.positionX,
            positionY: props.node.positionY,
            width: props.node.width,
            height: props.node.height,
            deadline: props.node.deadline
          }
        : null
    );
    setScheduleDate(props.node?.scheduledDate ?? "");
  }, [props.node]);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (draft) void props.onSave(draft);
  };

  return (
    <aside className="node-panel" aria-label="工作树详情">
      {draft && props.node ? (
        <form onSubmit={submit} className="form node-panel__form">
          <div className="section-heading">
            <div><span className="eyebrow">节点详情</span><h2>编辑节点</h2></div>
          </div>
          <label className="field">
            <span>标题</span>
            <input value={draft.title} onChange={(event) => setDraft({ ...draft, title: event.target.value })} />
          </label>
          <label className="field">
            <span>描述</span>
            <textarea rows={3} value={draft.description} onChange={(event) => setDraft({ ...draft, description: event.target.value })} />
          </label>
          <label className="field">
            <span>状态</span>
            <select
              value={draft.status}
              onChange={(event) => setDraft({ ...draft, status: event.target.value as WorkNodeStatus })}
            >
              {availableStatuses.map((status) => (
                <option key={status} value={status}>{workTreeService.statusLabel(status)}</option>
              ))}
            </select>
          </label>
          <div className="form__grid">
            {!isCheckInMode && <label className="field">
              <span>权重</span>
              <input type="number" min={1} step={1} value={draft.weight} onChange={(event) => setDraft({ ...draft, weight: Number(event.target.value) })} />
            </label>}
            <label className="field">
              <span>截止日期</span>
              <input type="date" value={draft.deadline ?? ""} onChange={(event) => setDraft({ ...draft, deadline: event.target.value || null })} />
            </label>
          </div>
          {!isCheckInMode && <label className="check-row">
            <input type="checkbox" checked={draft.includeInProgress} onChange={(event) => setDraft({ ...draft, includeInProgress: event.target.checked })} />
            计入项目进度
          </label>}
          {!isCheckInMode && <label className="check-row">
            <input type="checkbox" checked={draft.isOptional} onChange={(event) => setDraft({ ...draft, isOptional: event.target.checked })} />
            可选节点
          </label>}
          {isCheckInMode && <small>每日完成结果在安排区记录；工作树状态只表示该打卡事项是否已经开始执行。</small>}
          <button className="button button--primary" disabled={props.busy}>保存节点</button>
          <div className="button-row">
            <button type="button" className="button button--ghost" onClick={() => void props.onDuplicate()}>复制</button>
            <button type="button" className="button button--danger-ghost" onClick={() => void props.onDelete()}>删除</button>
          </div>
          {!isCheckInMode && <><hr />
          <label className="field">
            <span>安排到日历</span>
            <input type="date" value={scheduleDate} onChange={(event) => setScheduleDate(event.target.value)} />
          </label>
          <button type="button" className="button button--soft" disabled={!scheduleDate} onClick={() => void props.onSchedule(scheduleDate)}>
            {props.node.scheduledDate ? "更新安排关联" : "创建节点安排"}
          </button>
          <small>同一项目同一天仍只保留一条安排。</small>
          </>}
        </form>
      ) : (
        <div className="node-panel__project">
          <span className="eyebrow">项目设置</span>
          <h2>{props.project.name}</h2>
          <p>{props.project.description || "尚未填写项目说明。"}</p>
          {!isCheckInMode && <label className="field">
            <span>进度模式</span>
            <select value={props.project.progressMode} onChange={(event) => void props.onProgressMode(event.target.value as Project["progressMode"])}>
              <option value="average">平均节点</option>
              <option value="weighted">节点权重</option>
            </select>
          </label>}
          <p>{isCheckInMode ? "累计打卡率" : "当前自动进度"}：<strong>{props.project.currentProgress}%</strong></p>
          <button className="button button--soft" onClick={props.onEditProject}>编辑项目名称与说明</button>
          <button className="button button--danger-ghost" onClick={() => void props.onReset()}>仅重置工作树</button>
          <button className="button button--ghost" onClick={() => void props.onArchive()}>归档整个项目</button>
        </div>
      )}
    </aside>
  );
}
