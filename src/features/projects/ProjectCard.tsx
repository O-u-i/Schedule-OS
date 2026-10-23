import { useI18n } from "../../shared/i18n";
import { formatChineseDate, formatDateTime } from "../../shared/dates";
import { ProgressBar } from "../../shared/components/ProgressBar";
import { useId, useState, type CSSProperties, type PointerEvent } from "react";
import type { Project } from "./domain";

interface ProjectCardProps {
  project: Project;
  animationsEnabled: boolean;
  onEdit: () => void;
  onArrange: () => void;
  onHistory: () => void;
  onResetProgress: () => void;
  onArchive: () => void;
  onPointerDragStart: (event: PointerEvent<HTMLElement>) => void;
}

export function ProjectCard({
  project,
  animationsEnabled,
  onEdit,
  onArrange,
  onHistory,
  onResetProgress,
  onArchive,
  onPointerDragStart
}: ProjectCardProps) {
  const { t, locale } = useI18n();
  const isCheckInMode = project.projectType === "recurring"
    && project.recurrenceTrackingMode === "checkin";
  const [expanded, setExpanded] = useState(false);
  const detailId = useId();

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
        <button type="button" className="project-card__expand-hint project-card__toggle" aria-labelledby={`${detailId}-title`} aria-expanded={expanded} aria-controls={detailId} onClick={(event) => { event.stopPropagation(); setExpanded((value) => !value); }}>{expanded ? t("收起") : t("详情")}</button>
      </div>
      <h3 id={`${detailId}-title`}>{project.name}</h3>
      <div id={detailId} className="project-card__details" aria-hidden={!expanded} inert={!expanded}>
        <div>
          <span className="project-type-badge">
            {isCheckInMode ? t("周期 · 打卡") : project.projectType === "recurring" ? t("周期 · 节点") : t("长期")}
          </span>
          {project.description && <p>{project.description}</p>}
          <ProgressBar value={project.currentProgress} compact animated={animationsEnabled} />
          {isCheckInMode && <small>{t("累计打卡率 ")}{project.currentProgress}%</small>}
          <dl className="project-card__facts">
            <div><dt>{t("下一安排")}</dt><dd>{project.nextScheduleDate ? formatChineseDate(project.nextScheduleDate, false, locale) : t("尚未安排")}</dd></div>
            <div><dt>{isCheckInMode ? t("安排模式") : t("今日目标节点")}</dt><dd>{isCheckInMode ? t("周期打卡") : project.nextTargetProgress === null ? "—" : t("{value0} 个", { value0: String(project.nextTargetProgress) })}</dd></div>
            <div><dt>{t("最近更新")}</dt><dd>{formatDateTime(project.updatedAt, locale)}</dd></div>
          </dl>
          <dl className="project-card__stats" aria-label={t("项目安排统计")}>
            <div><dt>{t("安排日")}</dt><dd>{project.scheduledDays}</dd></div>
            <div><dt>{t("已提交")}</dt><dd>{project.submittedDays}</dd></div>
            <div><dt>{isCheckInMode ? t("累计打卡率") : t("日均完成节点")}</dt><dd>{isCheckInMode ? `${project.currentProgress}%` : project.averageActualIncrease ?? "—"}</dd></div>
            <div>
              <dt>{t("目标节点平均差")}</dt>
              <dd className={project.averageTargetVariance === null ? "" : project.averageTargetVariance > 0 ? "is-positive" : project.averageTargetVariance < 0 ? "is-negative" : ""}>
                {project.averageTargetVariance === null ? "—" : `${project.averageTargetVariance > 0 ? "+" : ""}${project.averageTargetVariance}`}
              </dd>
            </div>
          </dl>
          <div className="project-card__buttons">
            <button className="button button--soft" onClick={(event) => { event.stopPropagation(); onArrange(); }}>{t("安排到日期")}</button>
            {!isCheckInMode && <button className="button button--danger-ghost" onClick={(event) => { event.stopPropagation(); onResetProgress(); }}>{t("进度清零")}</button>}
            <button className="button button--ghost" onClick={(event) => { event.stopPropagation(); onHistory(); }}>{t("历史")}</button>
            <button className="button button--ghost" onClick={(event) => { event.stopPropagation(); onEdit(); }}>{t("编辑")}</button>
            <button className="button button--danger-ghost" onClick={(event) => { event.stopPropagation(); onArchive(); }}>{t("归档项目")}</button>
          </div>
        </div>
      </div>
    </article>
  );
}
