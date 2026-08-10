import { useState, type FormEvent } from "react";
import { Modal } from "../../shared/components/Modal";
import { toErrorMessage } from "../../shared/errors";
import {
  PROJECT_COLOR_PRESETS,
  type Project,
  type ProjectDraft,
  type ProjectType,
  type RecurrenceKind,
  type ProjectStatus
} from "./domain";
import { projectService } from "./projectService";

interface ProjectFormProps {
  project?: Project;
  onClose: () => void;
  onSaved: () => Promise<void> | void;
}

const STATUS_LABELS: Record<ProjectStatus, string> = {
  active: "进行中",
  paused: "已暂停",
  completed: "已完成"
};

export function ProjectForm({ project, onClose, onSaved }: ProjectFormProps) {
  const [draft, setDraft] = useState<ProjectDraft>({
    name: project?.name ?? "",
    description: project?.description ?? "",
    status: project?.status ?? "active",
    color: project?.color ?? "ocean",
    customColor: project?.customColor ?? "#3778d4",
    projectType: project?.projectType ?? "long_term",
    recurrenceKind: project?.recurrenceKind ?? null,
    recurrenceValue: project?.recurrenceValue ?? null,
    recurrenceStartDate: project?.recurrenceStartDate ?? null,
    recurrenceEndDate: project?.recurrenceEndDate ?? null,
    recurrenceCount: project?.recurrenceCount ?? null,
    recurrenceTrackingMode: project?.recurrenceTrackingMode ?? "node"
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setSaving(true);
    setError("");
    try {
      await projectService.save(draft, project?.id);
      await onSaved();
      onClose();
    } catch (cause) {
      setError(toErrorMessage(cause));
    } finally {
      setSaving(false);
    }
  };

  const archive = async () => {
    if (!project || !window.confirm("归档后项目和安排将从工作区隐藏。确定继续吗？")) return;
    setSaving(true);
    setError("");
    try {
      await projectService.archive(project.id);
      await onSaved();
      onClose();
    } catch (cause) {
      setError(toErrorMessage(cause));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal title={project ? "编辑项目" : "创建项目"} onClose={onClose}>
      <form className="form" onSubmit={submit}>
        <label className="field field--full">
          <span>项目名称 *</span>
          <input
            autoFocus
            value={draft.name}
            onChange={(event) => setDraft({ ...draft, name: event.target.value })}
            placeholder="例如：Personal Schedule OS"
          />
        </label>
        <label className="field field--full">
          <span>说明</span>
          <textarea
            rows={4}
            value={draft.description}
            onChange={(event) => setDraft({ ...draft, description: event.target.value })}
            placeholder="这个项目要达成什么结果？"
          />
        </label>
        <div className="form__grid">
          <label className="field">
            <span>项目类型</span>
            <select
              value={draft.projectType}
              disabled={project?.recurrenceTrackingMode === "checkin"}
              onChange={(event) => {
                const projectType = event.target.value as ProjectType;
                setDraft({
                  ...draft,
                  projectType,
                  recurrenceKind: projectType === "recurring" ? draft.recurrenceKind ?? "weekly" : null,
                  recurrenceValue: projectType === "recurring" ? draft.recurrenceValue ?? 1 : null,
                  recurrenceStartDate: projectType === "recurring"
                    ? draft.recurrenceStartDate ?? new Date().toISOString().slice(0, 10)
                    : null,
                  recurrenceEndDate: projectType === "recurring" ? draft.recurrenceEndDate : null,
                  recurrenceCount: projectType === "recurring" ? draft.recurrenceCount : null,
                  recurrenceTrackingMode: projectType === "recurring"
                    ? draft.recurrenceTrackingMode
                    : "node"
                });
              }}
            >
              <option value="long_term">长期项目</option>
              <option value="recurring">周期项目 / 课程表</option>
            </select>
            {project?.recurrenceTrackingMode === "checkin" && <small>打卡项目必须保持为周期项目。</small>}
          </label>
          <label className="field">
            <span>状态</span>
            <select
              value={draft.status}
              onChange={(event) =>
                setDraft({ ...draft, status: event.target.value as ProjectStatus })
              }
            >
              {Object.entries(STATUS_LABELS).map(([value, label]) => (
                <option key={value} value={value}>{label}</option>
              ))}
            </select>
          </label>
        </div>
        {draft.projectType === "recurring" && (
          <div className="recurrence-fields">
            <fieldset className="field field--full tracking-mode-field">
              <legend>安排模式</legend>
              <div className="tracking-mode-options">
                <label className={draft.recurrenceTrackingMode === "node" ? "is-selected" : ""}>
                  <input
                    type="radio"
                    name="recurrence-tracking-mode"
                    value="node"
                    checked={draft.recurrenceTrackingMode === "node"}
                    disabled={Boolean(project)}
                    onChange={() => setDraft({ ...draft, recurrenceTrackingMode: "node" })}
                  />
                  <strong>节点模式</strong>
                  <span>按工作树节点推进，保留未开始、进行中、已完成等完整状态。</span>
                </label>
                <label className={draft.recurrenceTrackingMode === "checkin" ? "is-selected" : ""}>
                  <input
                    type="radio"
                    name="recurrence-tracking-mode"
                    value="checkin"
                    checked={draft.recurrenceTrackingMode === "checkin"}
                    disabled={Boolean(project)}
                    onChange={() => setDraft({ ...draft, recurrenceTrackingMode: "checkin" })}
                  />
                  <strong>打卡模式</strong>
                  <span>所有节点共用项目周期，每个到期日分别记录完成、未完成或未记录。</span>
                </label>
              </div>
              {project && <small>安排模式在项目创建后不可修改。</small>}
            </fieldset>
            <label className="field">
              <span>周期方式</span>
              <select
                value={draft.recurrenceKind ?? "weekly"}
                onChange={(event) => setDraft({
                  ...draft,
                  recurrenceKind: event.target.value as RecurrenceKind,
                  recurrenceValue: 1
                })}
              >
                <option value="weekly">每周星期 X</option>
                <option value="monthly">每月 X 日</option>
                <option value="interval">每隔 X 天</option>
              </select>
            </label>
            <label className="field">
              <span>
                {draft.recurrenceKind === "weekly"
                  ? "星期（1=周一，7=周日）"
                  : draft.recurrenceKind === "monthly" ? "每月日期" : "间隔天数"}
              </span>
              <input
                type="number"
                min={1}
                max={draft.recurrenceKind === "weekly" ? 7 : draft.recurrenceKind === "monthly" ? 31 : 365}
                value={draft.recurrenceValue ?? 1}
                onChange={(event) => setDraft({ ...draft, recurrenceValue: Number(event.target.value) })}
              />
            </label>
            <label className="field">
              <span>周期开始日期</span>
              <input
                type="date"
                value={draft.recurrenceStartDate ?? ""}
                onChange={(event) => setDraft({ ...draft, recurrenceStartDate: event.target.value })}
              />
            </label>
            <label className="field">
              <span>终止日期（二选一）</span>
              <input
                type="date"
                value={draft.recurrenceEndDate ?? ""}
                disabled={draft.recurrenceCount !== null}
                onChange={(event) => setDraft({
                  ...draft,
                  recurrenceEndDate: event.target.value || null,
                  recurrenceCount: null
                })}
              />
            </label>
            <label className="field">
              <span>周期次数（二选一）</span>
              <input
                type="number"
                min={1}
                value={draft.recurrenceCount ?? ""}
                disabled={draft.recurrenceEndDate !== null}
                placeholder="例如 16 次"
                onChange={(event) => setDraft({
                  ...draft,
                  recurrenceCount: event.target.value ? Number(event.target.value) : null,
                  recurrenceEndDate: null
                })}
              />
            </label>
          </div>
        )}
        <fieldset className="field color-field">
          <legend>项目颜色</legend>
          <div className="color-picker-row">
            <input
              type="color"
              value={draft.customColor}
              onChange={(event) => setDraft({ ...draft, customColor: event.target.value })}
              aria-label="自由选择项目颜色"
            />
            <code>{draft.customColor.toUpperCase()}</code>
            <div className="color-options">
              {PROJECT_COLOR_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  className="color-swatch"
                  style={{ background: preset.hex }}
                  aria-label={`选择${preset.label}预设颜色`}
                  title={preset.label}
                  onClick={() => setDraft({
                    ...draft,
                    color: preset.legacyColor,
                    customColor: preset.hex
                  })}
                />
              ))}
            </div>
          </div>
        </fieldset>
        {error && <div className="form-error" role="alert">{error}</div>}
        <footer className="form__actions form__actions--spread">
          <div>
            {project && (
              <button type="button" className="button button--danger-ghost" disabled={saving} onClick={() => void archive()}>
                归档项目
              </button>
            )}
          </div>
          <div className="button-row">
            <button type="button" className="button button--ghost" onClick={onClose}>取消</button>
            <button type="submit" className="button button--primary" disabled={saving}>
              {saving ? "正在保存…" : "保存项目"}
            </button>
          </div>
        </footer>
      </form>
    </Modal>
  );
}
