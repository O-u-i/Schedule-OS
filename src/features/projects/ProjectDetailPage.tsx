import { useCallback, useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { ErrorState, LoadingState } from "../../shared/components/Feedback";
import { ProgressBar } from "../../shared/components/ProgressBar";
import { toErrorMessage } from "../../shared/errors";
import { TaskForm } from "../tasks/TaskForm";
import { TaskList } from "../tasks/TaskList";
import type { Task } from "../tasks/domain";
import { taskService } from "../tasks/taskService";
import { useTasks } from "../tasks/useTasks";
import type { Project } from "./domain";
import { ProjectForm } from "./ProjectForm";
import { projectService } from "./projectService";

export function ProjectDetailPage() {
  const { projectId = "" } = useParams();
  const navigate = useNavigate();
  const loader = useCallback(() => taskService.listByProject(projectId), [projectId]);
  const { tasks, loading, error, reload } = useTasks(loader, [loader]);
  const [project, setProject] = useState<Project | null>(null);
  const [pageError, setPageError] = useState("");
  const [editingTask, setEditingTask] = useState<Task | "new" | null>(null);
  const [editingProject, setEditingProject] = useState(false);

  const loadProject = useCallback(async () => {
    try {
      setProject(await projectService.get(projectId));
    } catch (cause) {
      setPageError(toErrorMessage(cause));
    }
  }, [projectId]);

  useEffect(() => {
    void loadProject();
  }, [loadProject]);

  const refresh = async () => {
    await Promise.all([reload(), loadProject()]);
  };

  const complete = async (task: Task) => {
    try {
      await taskService.complete(task);
      await refresh();
    } catch (cause) {
      setPageError(toErrorMessage(cause));
    }
  };

  const removeTask = async (task: Task) => {
    if (!window.confirm(`确定删除任务“${task.title}”吗？此操作无法撤销。`)) return;
    try {
      await taskService.delete(task.id);
      await refresh();
    } catch (cause) {
      setPageError(toErrorMessage(cause));
    }
  };

  const removeProject = async () => {
    if (
      !project ||
      !window.confirm(
        `确定删除项目“${project.name}”吗？关联任务会保留，但不再属于该项目。`
      )
    ) {
      return;
    }
    try {
      await projectService.delete(project.id);
      navigate("/projects");
    } catch (cause) {
      setPageError(toErrorMessage(cause));
    }
  };

  if (!project && !pageError) return <LoadingState label="正在加载项目详情…" />;

  return (
    <div className="page">
      <button className="back-link" onClick={() => navigate("/projects")}>
        ← 返回项目
      </button>
      {(pageError || error) && (
        <ErrorState message={pageError || error} onRetry={() => void refresh()} />
      )}
      {project && (
        <>
          <header className="project-detail-header">
            <div>
              <span className="eyebrow">项目详情</span>
              <h1>{project.name}</h1>
              <p>{project.description || "暂无项目说明"}</p>
            </div>
            <div className="header-actions">
              <button className="button button--ghost" onClick={() => setEditingProject(true)}>
                编辑项目
              </button>
              <button className="button button--danger" onClick={() => void removeProject()}>
                删除项目
              </button>
              <button className="button button--primary" onClick={() => setEditingTask("new")}>
                ＋ 添加任务
              </button>
            </div>
          </header>

          <div className="project-summary">
            <ProgressBar value={project.progress} />
            <div className="summary-stat">
              <strong>{project.taskCount}</strong>
              <span>全部任务</span>
            </div>
            <div className="summary-stat">
              <strong>{project.completedCount}</strong>
              <span>已完成</span>
            </div>
          </div>

          <section className="task-section">
            <div className="section-heading">
              <h2>项目任务</h2>
              <span>{tasks.length}</span>
            </div>
            {loading ? (
              <LoadingState />
            ) : (
              <TaskList
                tasks={tasks}
                emptyTitle="这个项目还没有任务"
                emptyDescription="添加一个可执行的下一步，让项目开始向前。"
                showDate
                onEdit={setEditingTask}
                onComplete={complete}
                onDelete={removeTask}
              />
            )}
          </section>
        </>
      )}

      {editingTask && project && (
        <TaskForm
          task={editingTask === "new" ? undefined : editingTask}
          projects={[project]}
          defaultProjectId={project.id}
          onClose={() => setEditingTask(null)}
          onSaved={refresh}
        />
      )}
      {editingProject && project && (
        <ProjectForm
          project={project}
          onClose={() => setEditingProject(false)}
          onSaved={loadProject}
        />
      )}
    </div>
  );
}
