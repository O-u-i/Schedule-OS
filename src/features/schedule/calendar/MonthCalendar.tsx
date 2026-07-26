import { useState } from "react";
import type { MonthGrid } from "../../../shared/dates";
import { parseLocalDate, todayKey } from "../../../shared/dates";
import type { ProjectSchedule } from "../domain";
import { PROJECT_DRAG_TYPE } from "../../projects/ProjectCard";

const WEEKDAYS = ["一", "二", "三", "四", "五", "六", "日"];

interface MonthCalendarProps {
  range: MonthGrid;
  byDate: Map<string, ProjectSchedule[]>;
  selectedDate: string;
  onSelectDate: (date: string) => void;
  onProjectDrop: (projectId: string, date: string) => void;
  onOpenSchedule: (schedule: ProjectSchedule) => void;
}

export function MonthCalendar({
  range,
  byDate,
  selectedDate,
  onSelectDate,
  onProjectDrop,
  onOpenSchedule
}: MonthCalendarProps) {
  const [dragOverDate, setDragOverDate] = useState("");
  const today = todayKey();

  return (
    <section className="calendar" aria-label={`${range.title}月历`}>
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
                date === dragOverDate ? "is-drag-over" : ""
              ].filter(Boolean).join(" ")}
              onClick={() => onSelectDate(date)}
              onDragOver={(event) => {
                if (event.dataTransfer.types.includes(PROJECT_DRAG_TYPE)) {
                  event.preventDefault();
                  event.dataTransfer.dropEffect = "copy";
                  setDragOverDate(date);
                }
              }}
              onDragLeave={() => setDragOverDate("")}
              onDrop={(event) => {
                event.preventDefault();
                setDragOverDate("");
                const projectId =
                  event.dataTransfer.getData(PROJECT_DRAG_TYPE) ||
                  event.dataTransfer.getData("text/plain");
                if (projectId) onProjectDrop(projectId, date);
              }}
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
                {items.slice(0, 3).map((schedule) => (
                  <button
                    key={schedule.id}
                    className={`schedule-chip schedule-chip--${schedule.projectColor}`}
                    title={`${schedule.projectName}：${schedule.startProgress}% → ${schedule.targetProgress}%`}
                    onClick={(event) => {
                      event.stopPropagation();
                      onOpenSchedule(schedule);
                    }}
                  >
                    <span>{schedule.projectName}</span>
                    <strong>{schedule.actualProgress ?? schedule.targetProgress}%</strong>
                  </button>
                ))}
                {items.length > 3 && <span className="calendar-day__more">+{items.length - 3}</span>}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
