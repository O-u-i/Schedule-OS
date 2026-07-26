import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { EmptyState, ErrorState, LoadingState } from "../../shared/components/Feedback";
import { ProgressBar } from "../../shared/components/ProgressBar";
import type { Project } from "./domain";
import { ProjectForm } from "./ProjectForm";
import { useProjects } from "./useProjects";

export function ProjectsPage() {
  const navigate = useNavigate();
  const { projects, loading, error, reload } = useProjects();
  const [editing, setEditing] = useState<Project | "new" | null>(null);

  return (
    <div className="page">
      <header className="page-header">
        <div>
          <span className="eyebrow">项目</span>
          <h1>持续推进，而不是凭感觉忙碌</h1>
          <p>项目进度由关联任务自动计算，无需重复维护。</p>
        </div>
        <button className="button button--primary" onClick={() => setEditing("new")}>
          ＋ 新建项目
        </button>
      </header>

      {error && <ErrorState message={error} onRetry={() => void reload()} />}
      {loading ? (
        <LoadingState label="正在加载项目…" />
      ) : projects.length === 0 ? (
        <EmptyState
          title="还没有项目"
          description="创建一个项目，把相关任务和进度放在一起。"
        />
      ) : (
        <div className="project-grid">
          {projects.map((project) => (
            <article
              className="project-card"
              key={project.id}
              onClick={() => navigate(`/projects/${project.id}`)}
            >
              <div className="project-card__top">
                <div>
                  <h2>{project.name}</h2>
                  <p>{project.description || "暂无项目说明"}</p>
                </div>
                <button
                  className="text-button"
                  onClick={(event) => {
                    event.stopPropagation();
                    setEditing(project);
                  }}
                >
                  编辑
                </button>
              </div>
              <ProgressBar value={project.progress} />
              <div className="project-card__stats">
                <span>{project.taskCount} 个任务</span>
                <span>{project.completedCount} 个已完成</span>
              </div>
            </article>
          ))}
        </div>
      )}

      {editing && (
        <ProjectForm
          project={editing === "new" ? undefined : editing}
          onClose={() => setEditing(null)}
          onSaved={reload}
        />
      )}
    </div>
  );
}

