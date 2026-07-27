import type { Project } from "./domain";
import { ProjectCard } from "./ProjectCard";
import type { PointerEvent } from "react";

interface ProjectRailProps {
  projects: Project[];
  loading: boolean;
  animationsEnabled: boolean;
  onCreate: () => void;
  onEdit: (project: Project) => void;
  onArrange: (project: Project) => void;
  onHistory: (project: Project) => void;
  onResetProgress: (project: Project) => void;
  onPointerDragStart: (project: Project, event: PointerEvent<HTMLElement>) => void;
}

export function ProjectRail({
  projects,
  loading,
  animationsEnabled,
  onCreate,
  onEdit,
  onArrange,
  onHistory,
  onResetProgress,
  onPointerDragStart
}: ProjectRailProps) {
  const longTermProjects = projects.filter((project) => project.projectType === "long_term");
  const recurringProjects = projects.filter((project) => project.projectType === "recurring");
  const renderProject = (project: Project) => (
    <ProjectCard
      key={project.id}
      project={project}
      animationsEnabled={animationsEnabled}
      onEdit={() => onEdit(project)}
      onArrange={() => onArrange(project)}
      onHistory={() => onHistory(project)}
      onResetProgress={() => onResetProgress(project)}
      onPointerDragStart={(event) => onPointerDragStart(project, event)}
    />
  );
  return (
    <aside className="project-rail" aria-label="项目区">
      <header className="section-heading">
        <div>
          <span className="eyebrow">项目区</span>
          <h2>项目</h2>
        </div>
        <button className="button button--primary button--small" onClick={onCreate}>
          ＋ 新建
        </button>
      </header>
      <p className="rail-hint">拖动项目卡片到日历日期，或使用“安排到日期”。</p>
      <div className="project-rail__list">
        {loading && <div className="state-card">正在读取项目…</div>}
        {!loading && projects.length === 0 && (
          <div className="empty-card">
            <strong>先创建一个长期项目</strong>
            <span>项目会持续存在，日历里记录的是每天的阶段目标。</span>
          </div>
        )}
        {longTermProjects.length > 0 && <h3 className="project-group-title">长期项目</h3>}
        {longTermProjects.map(renderProject)}
        {recurringProjects.length > 0 && <h3 className="project-group-title">周期项目 / 课程表</h3>}
        {recurringProjects.map(renderProject)}
      </div>
    </aside>
  );
}
