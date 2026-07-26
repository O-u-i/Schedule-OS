import type { Task } from "./domain";
import { ProgressBar } from "../../shared/components/ProgressBar";

interface TaskCardProps {
  task: Task;
  onEdit: (task: Task) => void;
  onComplete: (task: Task) => void;
  onDelete: (task: Task) => void;
  showDate?: boolean;
}

const STATUS_LABELS = {
  todo: "待开始",
  in_progress: "进行中",
  completed: "已完成"
};

export function TaskCard({
  task,
  onEdit,
  onComplete,
  onDelete,
  showDate = false
}: TaskCardProps) {
  return (
    <article className={`task-card task-card--${task.status}`}>
      <button
        className={`task-check ${task.status === "completed" ? "is-complete" : ""}`}
        onClick={() => task.status !== "completed" && onComplete(task)}
        disabled={task.status === "completed"}
        aria-label={task.status === "completed" ? "任务已完成" : "标记任务完成"}
      >
        {task.status === "completed" ? "✓" : ""}
      </button>

      <div className="task-card__content">
        <div className="task-card__heading">
          <h3>{task.title}</h3>
          <span className={`status status--${task.status}`}>
            {STATUS_LABELS[task.status]}
          </span>
        </div>
        <div className="task-card__meta">
          {showDate && <span>{task.taskDate}</span>}
          <span>{task.startTime ? `${task.startTime}–${task.endTime}` : "未安排时间"}</span>
          {task.projectName && <span className="project-chip">{task.projectName}</span>}
        </div>
        {task.description && <p>{task.description}</p>}
        <ProgressBar value={task.progress} compact />
      </div>

      <div className="task-card__actions">
        <button className="text-button" onClick={() => onEdit(task)}>
          编辑
        </button>
        <button className="text-button text-button--danger" onClick={() => onDelete(task)}>
          删除
        </button>
      </div>
    </article>
  );
}

