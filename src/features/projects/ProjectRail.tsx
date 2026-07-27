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
  onPointerDragStart
}: ProjectRailProps) {
  return (
    <aside className="project-rail" aria-label="长期项目">
      <header className="section-heading">
        <div>
          <span className="eyebrow">项目区</span>
          <h2>长期项目</h2>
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
        {projects.map((project) => (
          <ProjectCard
            key={project.id}
            project={project}
            animationsEnabled={animationsEnabled}
            onEdit={() => onEdit(project)}
            onArrange={() => onArrange(project)}
            onHistory={() => onHistory(project)}
            onPointerDragStart={(event) => onPointerDragStart(project, event)}
          />
        ))}
      </div>
    </aside>
  );
}
