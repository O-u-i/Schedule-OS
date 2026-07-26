import { useCallback, useMemo, useState } from "react";
import { ErrorState, LoadingState } from "../../shared/components/Feedback";
import {
  addDays,
  formatChineseDate,
  formatWeekCaption,
  parseLocalDate,
  weekRange
} from "../../shared/dates";
import { toErrorMessage } from "../../shared/errors";
import { useProjects } from "../projects/useProjects";
import type { Task } from "./domain";
import { TaskForm } from "./TaskForm";
import { TaskCard } from "./TaskCard";
import { taskService } from "./taskService";
import { useTasks } from "./useTasks";

export function WeekPage() {
  const [anchor, setAnchor] = useState(() => new Date());
  const range = useMemo(() => weekRange(anchor), [anchor]);
  const loader = useCallback(
    () => taskService.listBetween(range.start, range.end),
    [range.start, range.end]
  );
  const { tasks, loading, error, reload } = useTasks(loader, [loader]);
  const { projects } = useProjects();
  const [editing, setEditing] = useState<Task | "new" | null>(null);
  const [defaultDate, setDefaultDate] = useState(range.start);
  const [actionError, setActionError] = useState("");

  const byDate = useMemo(
    () =>
      Object.fromEntries(
        range.days.map((date) => [date, tasks.filter((task) => task.taskDate === date)])
      ),
    [range.days, tasks]
  );

  const moveWeek = (amount: number) =>
    setAnchor(addDays(parseLocalDate(range.start), amount * 7));

  const complete = async (task: Task) => {
    try {
      await taskService.complete(task);
      await reload();
    } catch (cause) {
      setActionError(toErrorMessage(cause));
    }
  };

  const remove = async (task: Task) => {
    if (!window.confirm(`确定删除任务“${task.title}”吗？此操作无法撤销。`)) return;
    try {
      await taskService.delete(task.id);
      await reload();
    } catch (cause) {
      setActionError(toErrorMessage(cause));
    }
  };

  return (
    <div className="page">
      <header className="page-header page-header--week">
        <div>
          <span className="eyebrow">本周</span>
          <h1>{formatWeekCaption(range.start, range.end)}</h1>
          <p>用一周的尺度看清时间分布与推进节奏。</p>
        </div>
        <div className="week-controls">
          <button className="button button--ghost" onClick={() => moveWeek(-1)}>
            ← 上一周
          </button>
          <button className="button button--ghost" onClick={() => setAnchor(new Date())}>
            回到本周
          </button>
          <button className="button button--ghost" onClick={() => moveWeek(1)}>
            下一周 →
          </button>
        </div>
      </header>

      {(error || actionError) && (
        <ErrorState message={error || actionError} onRetry={() => void reload()} />
      )}
      {loading ? (
        <LoadingState label="正在展开本周安排…" />
      ) : (
        <div className="week-grid">
          {range.days.map((date) => (
            <section className="day-column" key={date}>
              <header>
                <div>
                  <span>{formatChineseDate(date)}</span>
                  <strong>{byDate[date].length}</strong>
                </div>
                <button
                  className="icon-button"
                  aria-label={`在${date}新建任务`}
                  onClick={() => {
                    setDefaultDate(date);
                    setEditing("new");
                  }}
                >
                  ＋
                </button>
              </header>
              <div className="day-column__tasks">
                {byDate[date].length === 0 ? (
                  <p className="day-empty">暂无安排</p>
                ) : (
                  byDate[date].map((task) => (
                    <TaskCard
                      key={task.id}
                      task={task}
                      onEdit={setEditing}
                      onComplete={complete}
                      onDelete={remove}
                    />
                  ))
                )}
              </div>
            </section>
          ))}
        </div>
      )}

      {editing && (
        <TaskForm
          task={editing === "new" ? undefined : editing}
          projects={projects}
          defaultDate={defaultDate}
          onClose={() => setEditing(null)}
          onSaved={reload}
        />
      )}
    </div>
  );
}

