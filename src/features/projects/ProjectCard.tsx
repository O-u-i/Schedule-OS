import { formatChineseDate, formatDateTime } from "../../shared/dates";
import { ProgressBar } from "../../shared/components/ProgressBar";
import type { Project } from "./domain";

interface ProjectCardProps {
  project: Project;
  animationsEnabled: boolean;
  onEdit: () => void;
  onArrange: () => void;
  onHistory: () => void;
}

export const PROJECT_DRAG_TYPE = "application/x-personal-schedule-project";

export function ProjectCard({
  project,
  animationsEnabled,
  onEdit,
  onArrange,
  onHistory
}: ProjectCardProps) {
  return (
    <article
      className={`project-card project-card--${project.color}`}
      draggable
      onDragStart={(event) => {
        event.dataTransfer.effectAllowed = "copy";
        event.dataTransfer.setData(PROJECT_DRAG_TYPE, project.id);
        event.dataTransfer.setData("text/plain", project.id);
      }}
    >
      <div className="project-card__top">
        <span className={`project-dot project-dot--${project.color}`} />
        <button className="text-button" onClick={onEdit} aria-label={`编辑${project.name}`}>
          编辑
        </button>
      </div>
      <h3>{project.name}</h3>
      {project.description && <p>{project.description}</p>}
      <ProgressBar value={project.currentProgress} compact animated={animationsEnabled} />
      <dl className="project-card__facts">
        <div>
          <dt>下一安排</dt>
          <dd>{project.nextScheduleDate ? formatChineseDate(project.nextScheduleDate) : "尚未安排"}</dd>
        </div>
        <div>
          <dt>下一目标</dt>
          <dd>{project.nextTargetProgress === null ? "—" : `${project.nextTargetProgress}%`}</dd>
        </div>
        <div>
          <dt>最近更新</dt>
          <dd>{formatDateTime(project.updatedAt)}</dd>
        </div>
      </dl>
      <div className="project-card__buttons">
        <button className="button button--soft" onClick={onArrange}>安排到日期</button>
        <button className="button button--ghost" onClick={onHistory}>历史</button>
      </div>
    </article>
  );
}
