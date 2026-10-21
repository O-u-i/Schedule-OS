import { useI18n } from "../../../shared/i18n";
import type { ProjectSchedule } from "../domain";
import { formatChineseDate } from "../../../shared/dates";
import type { CSSProperties } from "react";

interface DaySchedulePanelProps {
  date: string;
  schedules: ProjectSchedule[];
  onOpen: (schedule: ProjectSchedule) => void;
}

export function DaySchedulePanel({ date, schedules, onOpen }: DaySchedulePanelProps) {
  const { t, locale } = useI18n();
  return (
    <section className="day-panel">
      <header>
        <div>
          <span className="eyebrow">{t("选中日期")}</span>
          <h2>{formatChineseDate(date, true, locale)}</h2>
        </div>
        <span className="count-badge">{schedules.length} {t(" 项安排")}</span>
      </header>
      {schedules.length === 0 ? (
        <div className="empty-card empty-card--compact">
          <strong>{t("这一天还没有安排")}</strong>
          <span>{t("把左侧项目拖到上方日期即可创建阶段目标。")}</span>
        </div>
      ) : (
        <div className="day-panel__list">
          {schedules.map((schedule) => (
            <button
              key={schedule.id}
              className={`day-schedule day-schedule--${schedule.projectColor}`}
              style={{ "--project-color": schedule.projectColor } as CSSProperties}
              onClick={() => onOpen(schedule)}
            >
              <span className={`project-dot project-dot--${schedule.projectColor}`} />
              <div>
                <strong>{schedule.isRecurring ? "↻ " : ""}{schedule.projectName}</strong>
                <span>{schedule.recurrenceTrackingMode === "checkin"
                  ? t("打卡 {value0} / {value1} 项", { value0: String(schedule.checkInItems.filter((item) => item.result === "completed").length), value1: String(schedule.checkInItems.length) })
                  : t("起始 {value0} · 目标位置 {value1} 节点", { value0: String(schedule.startNodeIds.length), value1: String(new Set([...schedule.startNodeIds, ...schedule.targetNodeIds]).size) })}
                </span>
                {schedule.note && <small>{schedule.note}</small>}
              </div>
              <b>
                {schedule.recurrenceTrackingMode === "checkin"
                  ? schedule.status === "submitted" ? t("已记录") : t("待打卡")
                  : schedule.status === "submitted"
                  ? t("实际 {value0} 节点", { value0: String(new Set([...schedule.startNodeIds, ...schedule.actualNodeIds]).size) })
                  : t("待提交")}
              </b>
            </button>
          ))}
        </div>
      )}
    </section>
  );
}
