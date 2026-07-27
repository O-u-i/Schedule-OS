import { formatChineseDate, formatDateTime } from "../../shared/dates";
import { ProgressBar } from "../../shared/components/ProgressBar";
import { useState, type CSSProperties, type PointerEvent } from "react";
import type { Project } from "./domain";

interface ProjectCardProps {
  project: Project;
  animationsEnabled: boolean;
  onEdit: () => void;
  onArrange: () => void;
  onHistory: () => void;
  onPointerDragStart: (event: PointerEvent<HTMLElement>) => void;
}

export function ProjectCard({
  project,
  animationsEnabled,
  onEdit,
  onArrange,
  onHistory,
  onPointerDragStart
}: ProjectCardProps) {
  const [expanded, setExpanded] = useState(false);
  return (
    <article
      className={`project-card project-card--${project.color} ${expanded ? "is-expanded" : ""}`}
      style={{ "--project-color": project.customColor } as CSSProperties}
      onPointerDown={onPointerDragStart}
      onClick={() => setExpanded((value) => !value)}
    >
      <div className="project-card__top">
        <div className="project-card__drag-cue" aria-hidden="true">
          <span className={`project-dot project-dot--${project.color}`} />
          <span className="drag-grip">⠿</span>
        </div>
        <span className="project-card__expand-hint">{expanded ? "收起" : "详情"}</span>
      </div>
      <h3>{project.name}</h3>
      <div className="project-card__details">
        <div>
          <span className="project-type-badge">
            {project.projectType === "recurring" ? "周期" : "长期"}
          </span>
          {project.description && <p>{project.description}</p>}
          <ProgressBar value={project.currentProgress} compact animated={animationsEnabled} />
          <dl className="project-card__facts">
            <div><dt>下一安排</dt><dd>{project.nextScheduleDate ? formatChineseDate(project.nextScheduleDate) : "尚未安排"}</dd></div>
            <div><dt>今日目标节点</dt><dd>{project.nextTargetProgress === null ? "—" : `${project.nextTargetProgress} 个`}</dd></div>
            <div><dt>最近更新</dt><dd>{formatDateTime(project.updatedAt)}</dd></div>
          </dl>
          <dl className="project-card__stats" aria-label="项目安排统计">
            <div><dt>安排日</dt><dd>{project.scheduledDays}</dd></div>
            <div><dt>已提交</dt><dd>{project.submittedDays}</dd></div>
            <div><dt>日均完成节点</dt><dd>{project.averageActualIncrease ?? "—"}</dd></div>
            <div>
              <dt>目标节点平均差</dt>
              <dd className={project.averageTargetVariance === null ? "" : project.averageTargetVariance > 0 ? "is-positive" : project.averageTargetVariance < 0 ? "is-negative" : ""}>
                {project.averageTargetVariance === null ? "—" : `${project.averageTargetVariance > 0 ? "+" : ""}${project.averageTargetVariance}`}
              </dd>
            </div>
          </dl>
          <div className="project-card__buttons">
            <button className="button button--soft" onClick={(event) => { event.stopPropagation(); onArrange(); }}>安排到日期</button>
            <button className="button button--ghost" onClick={(event) => { event.stopPropagation(); onHistory(); }}>历史</button>
            <button className="button button--ghost" onClick={(event) => { event.stopPropagation(); onEdit(); }}>编辑</button>
          </div>
        </div>
      </div>
    </article>
  );
}
