import { useCallback, useMemo, useState } from "react";
import { ErrorState, LoadingState } from "../../shared/components/Feedback";
import { formatChineseDate, todayKey } from "../../shared/dates";
import { toErrorMessage } from "../../shared/errors";
import { useProjects } from "../projects/useProjects";
import { groupTodayTasks, type Task } from "./domain";
import { TaskForm } from "./TaskForm";
import { TaskList } from "./TaskList";
import { taskService } from "./taskService";
import { useTasks } from "./useTasks";

export function TodayPage() {
  const today = todayKey();
  const loader = useCallback(() => taskService.listTodayAndOverdue(today), [today]);
  const { tasks, loading, error, reload } = useTasks(loader, [loader]);
  const { projects } = useProjects();
  const [editing, setEditing] = useState<Task | "new" | null>(null);
  const [actionError, setActionError] = useState("");
  const grouped = useMemo(() => groupTodayTasks(tasks, today), [tasks, today]);

  const complete = async (task: Task) => {
    setActionError("");
    try {
      await taskService.complete(task);
      await reload();
    } catch (cause) {
      setActionError(toErrorMessage(cause));
    }
  };

  const remove = async (task: Task) => {
    if (!window.confirm(`确定删除任务“${task.title}”吗？此操作无法撤销。`)) return;
    setActionError("");
    try {
      await taskService.delete(task.id);
      await reload();
    } catch (cause) {
      setActionError(toErrorMessage(cause));
    }
  };

  const listActions = {
    onEdit: (task: Task) => setEditing(task),
    onComplete: complete,
    onDelete: remove
  };

  return (
    <div className="page">
      <header className="page-header">
        <div>
          <span className="eyebrow">今天</span>
          <h1>{formatChineseDate(today, true)}</h1>
          <p>先完成最重要的事，再把进度清晰地留在这里。</p>
        </div>
        <button className="button button--primary" onClick={() => setEditing("new")}>
          ＋ 新建任务
        </button>
      </header>

      {(error || actionError) && (
        <ErrorState message={error || actionError} onRetry={() => void reload()} />
      )}
      {loading ? (
        <LoadingState label="正在整理今日安排…" />
      ) : (
        <div className="today-sections">
          {grouped.overdue.length > 0 && (
            <section className="task-section task-section--overdue">
              <div className="section-heading">
                <h2>逾期未完成</h2>
                <span>{grouped.overdue.length}</span>
              </div>
              <TaskList
                tasks={grouped.overdue}
                emptyTitle=""
                emptyDescription=""
                showDate
                {...listActions}
              />
            </section>
          )}

          <section className="task-section">
            <div className="section-heading">
              <h2>今日待办</h2>
              <span>{grouped.pending.length}</span>
            </div>
            <TaskList
              tasks={grouped.pending}
              emptyTitle="今天还没有待办"
              emptyDescription="给今天留一个清晰、可完成的目标。"
              {...listActions}
            />
          </section>

          <section className="task-section task-section--completed">
            <div className="section-heading">
              <h2>今日已完成</h2>
              <span>{grouped.completed.length}</span>
            </div>
            <TaskList
              tasks={grouped.completed}
              emptyTitle="完成的任务会出现在这里"
              emptyDescription="每一个勾选，都是今天真实推进的一步。"
              {...listActions}
            />
          </section>
        </div>
      )}

      {editing && (
        <TaskForm
          task={editing === "new" ? undefined : editing}
          projects={projects}
          onClose={() => setEditing(null)}
          onSaved={reload}
        />
      )}
    </div>
  );
}

