import type { ProjectSchedule } from "../domain";
import { formatChineseDate } from "../../../shared/dates";
import type { CSSProperties } from "react";

interface DaySchedulePanelProps {
  date: string;
  schedules: ProjectSchedule[];
  onOpen: (schedule: ProjectSchedule) => void;
}

export function DaySchedulePanel({ date, schedules, onOpen }: DaySchedulePanelProps) {
  return (
    <section className="day-panel">
      <header>
        <div>
          <span className="eyebrow">选中日期</span>
          <h2>{formatChineseDate(date, true)}</h2>
        </div>
        <span className="count-badge">{schedules.length} 项安排</span>
      </header>
      {schedules.length === 0 ? (
        <div className="empty-card empty-card--compact">
          <strong>这一天还没有安排</strong>
          <span>把左侧项目拖到上方日期即可创建阶段目标。</span>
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
                  ? `打卡 ${schedule.checkInItems.filter((item) => item.result === "completed").length} / ${schedule.checkInItems.length} 项`
                  : `起始 ${schedule.startNodeIds.length} · 目标位置 ${new Set([...schedule.startNodeIds, ...schedule.targetNodeIds]).size} 节点`}
                </span>
                {schedule.note && <small>{schedule.note}</small>}
              </div>
              <b>
                {schedule.recurrenceTrackingMode === "checkin"
                  ? schedule.status === "submitted" ? "已记录" : "待打卡"
                  : schedule.status === "submitted"
                  ? `实际 ${new Set([...schedule.startNodeIds, ...schedule.actualNodeIds]).size} 节点`
                  : "待提交"}
              </b>
            </button>
          ))}
        </div>
      )}
    </section>
  );
}
