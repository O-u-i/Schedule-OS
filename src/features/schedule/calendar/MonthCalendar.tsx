import type { MonthGrid } from "../../../shared/dates";
import { parseLocalDate, todayKey } from "../../../shared/dates";
import type { ProjectSchedule } from "../domain";
import type { CSSProperties } from "react";

const WEEKDAYS = ["一", "二", "三", "四", "五", "六", "日"];

interface MonthCalendarProps {
  range: MonthGrid;
  byDate: Map<string, ProjectSchedule[]>;
  selectedDate: string;
  onSelectDate: (date: string) => void;
  onOpenSchedule: (schedule: ProjectSchedule) => void;
  dragging: boolean;
  pointerOverDate: string;
  dropPulseDate: string;
  animated: boolean;
}

export function MonthCalendar({
  range,
  byDate,
  selectedDate,
  onSelectDate,
  onOpenSchedule,
  dragging,
  pointerOverDate,
  dropPulseDate,
  animated
}: MonthCalendarProps) {
  const today = todayKey();

  return (
    <section
      className={`calendar ${animated ? "is-drag-animated" : ""}`}
      aria-label={`${range.title}月历`}
    >
      <div className="calendar__weekdays">
        {WEEKDAYS.map((weekday) => <span key={weekday}>周{weekday}</span>)}
      </div>
      <div className="calendar__grid">
        {range.days.map((date) => {
          const items = byDate.get(date) ?? [];
          const currentMonth = date.startsWith(range.monthKey);
          const day = parseLocalDate(date).getDate();
          return (
            <div
              key={date}
              className={[
                "calendar-day",
                currentMonth ? "" : "is-outside",
                date === today ? "is-today" : "",
                date === selectedDate ? "is-selected" : "",
                dragging ? "is-drop-target" : "",
                date === pointerOverDate ? "is-drag-over" : "",
                date === dropPulseDate ? "is-drop-pulse" : ""
              ].filter(Boolean).join(" ")}
              data-schedule-date={date}
              onClick={() => onSelectDate(date)}
            >
              <button
                className="calendar-day__number"
                aria-label={`选择 ${date}`}
                onClick={(event) => {
                  event.stopPropagation();
                  onSelectDate(date);
                }}
              >
                {day}
              </button>
              <div className="calendar-day__items">
                {items.slice(0, 6).map((schedule) => (
                  <button
                    key={schedule.id}
                    className={`schedule-chip schedule-chip--${schedule.projectColor}`}
                    style={{ "--chip": schedule.projectColor } as CSSProperties}
                    title={schedule.recurrenceTrackingMode === "checkin"
                      ? `${schedule.projectName}：周期打卡 ${schedule.checkInItems.length} 项`
                      : `${schedule.projectName}：今日目标 ${schedule.targetNodeIds.length} 个节点`}
                    onClick={(event) => {
                      event.stopPropagation();
                      onOpenSchedule(schedule);
                    }}
                  >
                    <span>{schedule.isRecurring ? "↻ " : ""}{schedule.projectName}</span>
                    <strong>{schedule.status === "submitted" ? `${schedule.actualNodeIds.length}✓` : `${schedule.targetNodeIds.length} 节点`}</strong>
                  </button>
                ))}
                {items.length > 6 && <span className="calendar-day__more">+{items.length - 6}</span>}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
