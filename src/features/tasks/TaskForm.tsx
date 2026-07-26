import { useState, type FormEvent } from "react";
import type { Project } from "../projects/domain";
import { Modal } from "../../shared/components/Modal";
import { todayKey } from "../../shared/dates";
import { toErrorMessage } from "../../shared/errors";
import {
  draftFromTask,
  type Task,
  type TaskDraft,
  type TaskStatus
} from "./domain";
import { taskService } from "./taskService";

interface TaskFormProps {
  task?: Task;
  projects: Project[];
  defaultDate?: string;
  defaultProjectId?: string;
  onClose: () => void;
  onSaved: () => Promise<void> | void;
}

const EMPTY_DRAFT = (date: string): TaskDraft => ({
  title: "",
  description: "",
  taskDate: date,
  startTime: "",
  endTime: "",
  status: "todo",
  progress: 0,
  projectId: ""
});

export function TaskForm({
  task,
  projects,
  defaultDate,
  defaultProjectId,
  onClose,
  onSaved
}: TaskFormProps) {
  const [draft, setDraft] = useState<TaskDraft>(
    task
      ? draftFromTask(task)
      : {
          ...EMPTY_DRAFT(defaultDate ?? todayKey()),
          projectId: defaultProjectId ?? ""
        }
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const update = <K extends keyof TaskDraft>(key: K, value: TaskDraft[K]) => {
    setDraft((current) => ({ ...current, [key]: value }));
  };

  const changeStatus = (status: TaskStatus) => {
    setDraft((current) => ({
      ...current,
      status,
      progress:
        status === "completed"
          ? 100
          : status === "todo"
            ? 0
            : current.progress === 100
              ? 50
              : current.progress
    }));
  };

  const changeProgress = (progress: number) => {
    setDraft((current) => ({
      ...current,
      progress,
      status:
        progress === 100 ? "completed" : progress === 0 ? "todo" : "in_progress"
    }));
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setSaving(true);
    setError("");
    try {
      await taskService.save(draft, task?.id);
      await onSaved();
      onClose();
    } catch (cause) {
      setError(toErrorMessage(cause));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal title={task ? "编辑任务" : "新建任务"} onClose={onClose}>
      <form className="form" onSubmit={submit}>
        <label className="field field--full">
          <span>标题 *</span>
          <input
            autoFocus
            value={draft.title}
            onChange={(event) => update("title", event.target.value)}
            placeholder="例如：整理本周计划"
          />
        </label>

        <label className="field field--full">
          <span>说明</span>
          <textarea
            rows={3}
            value={draft.description}
            onChange={(event) => update("description", event.target.value)}
            placeholder="补充任务背景或完成标准"
          />
        </label>

        <label className="field">
          <span>日期 *</span>
          <input
            type="date"
            value={draft.taskDate}
            onChange={(event) => update("taskDate", event.target.value)}
          />
        </label>

        <label className="field">
          <span>所属项目</span>
          <select
            value={draft.projectId}
            onChange={(event) => update("projectId", event.target.value)}
          >
            <option value="">不关联项目</option>
            {projects.map((project) => (
              <option value={project.id} key={project.id}>
                {project.name}
              </option>
            ))}
          </select>
        </label>

        <label className="field">
          <span>开始时间</span>
          <input
            type="time"
            value={draft.startTime}
            onChange={(event) => update("startTime", event.target.value)}
          />
        </label>

        <label className="field">
          <span>结束时间</span>
          <input
            type="time"
            value={draft.endTime}
            onChange={(event) => update("endTime", event.target.value)}
          />
        </label>

        <label className="field">
          <span>状态</span>
          <select
            value={draft.status}
            onChange={(event) => changeStatus(event.target.value as TaskStatus)}
          >
            <option value="todo">待开始</option>
            <option value="in_progress">进行中</option>
            <option value="completed">已完成</option>
          </select>
        </label>

        <label className="field">
          <span>进度：{draft.progress}%</span>
          <input
            className="range-input"
            type="range"
            min={0}
            max={100}
            step={5}
            value={draft.progress}
            onChange={(event) => changeProgress(Number(event.target.value))}
          />
        </label>

        {error && <div className="form-error">{error}</div>}

        <footer className="form__actions">
          <button type="button" className="button button--ghost" onClick={onClose}>
            取消
          </button>
          <button type="submit" className="button button--primary" disabled={saving}>
            {saving ? "正在保存…" : "保存任务"}
          </button>
        </footer>
      </form>
    </Modal>
  );
}
