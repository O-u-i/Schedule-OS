import { useState, type FormEvent } from "react";
import { Modal } from "../../shared/components/Modal";
import { toErrorMessage } from "../../shared/errors";
import {
  PROJECT_COLORS,
  type Project,
  type ProjectColor,
  type ProjectDraft,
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
    color: project?.color ?? "ocean"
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
    <Modal title={project ? "编辑项目" : "创建长期项目"} onClose={onClose}>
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
          <fieldset className="field color-field">
            <legend>颜色</legend>
            <div className="color-options">
              {PROJECT_COLORS.map((color) => (
                <button
                  key={color}
                  type="button"
                  className={`color-swatch color-swatch--${color} ${draft.color === color ? "is-selected" : ""}`}
                  aria-label={`选择${color}颜色`}
                  aria-pressed={draft.color === color}
                  onClick={() => setDraft({ ...draft, color: color as ProjectColor })}
                />
              ))}
            </div>
          </fieldset>
        </div>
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
