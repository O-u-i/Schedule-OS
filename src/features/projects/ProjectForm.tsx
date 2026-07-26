import { useState, type FormEvent } from "react";
import { Modal } from "../../shared/components/Modal";
import { toErrorMessage } from "../../shared/errors";
import type { Project, ProjectDraft } from "./domain";
import { projectService } from "./projectService";

interface ProjectFormProps {
  project?: Project;
  onClose: () => void;
  onSaved: () => Promise<void> | void;
}

export function ProjectForm({ project, onClose, onSaved }: ProjectFormProps) {
  const [draft, setDraft] = useState<ProjectDraft>({
    name: project?.name ?? "",
    description: project?.description ?? ""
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

  return (
    <Modal title={project ? "编辑项目" : "新建项目"} onClose={onClose}>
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
            rows={5}
            value={draft.description}
            onChange={(event) => setDraft({ ...draft, description: event.target.value })}
            placeholder="这个项目为什么重要，完成时应是什么样子？"
          />
        </label>
        {error && <div className="form-error">{error}</div>}
        <footer className="form__actions">
          <button type="button" className="button button--ghost" onClick={onClose}>
            取消
          </button>
          <button type="submit" className="button button--primary" disabled={saving}>
            {saving ? "正在保存…" : "保存项目"}
          </button>
        </footer>
      </form>
    </Modal>
  );
}

