import { useI18n } from "../../../shared/i18n";
import type { MonthGrid } from "../../../shared/dates";
import { addDays, parseLocalDate, toLocalDateKey, todayKey } from "../../../shared/dates";
import { groupByScheduledDate, type ProjectSchedule } from "../domain";
import { useMemo, type CSSProperties, type DragEvent as ReactDragEvent, type KeyboardEvent } from "react";
import type { RoutineEvent } from "../../routine/agendaService";
import { hasAgendaDragType, writeAgendaDrag } from "../../routine/agendaDrag";
import { referenceClock } from "../../planning/weeklyReferenceDomain";

const WEEKDAY_DATES = [5, 6, 7, 8, 9, 10, 11]; // Monday to Sunday in January 2026.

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
  routineEvents?: RoutineEvent[];
  onOpenRoutine?: (event: RoutineEvent) => void;
  agendaDropDate?: string;
  onAgendaDragOver?: (date: string) => void;
  onAgendaDragLeave?: (date: string) => void;
  onAgendaDrop?: (event: ReactDragEvent<HTMLDivElement>, date: string) => void;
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
  animated,
  routineEvents,
  onOpenRoutine,
  agendaDropDate = "",
  onAgendaDragOver,
  onAgendaDragLeave,
  onAgendaDrop
}: MonthCalendarProps) {
  const { t, locale } = useI18n();
  const today = todayKey();
  const agendaByDate = useMemo(() => groupByScheduledDate(
    routineEvents?.filter(item => item.status === "scheduled") ?? []
  ), [routineEvents]);
  const days = useMemo(() => {
    const format = new Intl.DateTimeFormat(locale, { dateStyle: "full" });
    return range.days.map(date => {
      const value = parseLocalDate(date);
      return { date, day: value.getDate(), dateLabel: format.format(value) };
    });
  }, [locale, range.days]);
  const weekdays = useMemo(() => {
    const format = new Intl.DateTimeFormat(locale, { weekday: "short" });
    return WEEKDAY_DATES.map(day => format.format(new Date(2026, 0, day)));
  }, [locale]);
  const selectedVisible = range.days.includes(selectedDate);
  const selectWithKeyboard = (event: KeyboardEvent<HTMLButtonElement>, date: string) => {
    const offsets: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };
    const offset = offsets[event.key];
    if (offset === undefined) return;
    const next = toLocalDateKey(addDays(parseLocalDate(date), offset));
    const button = event.currentTarget.closest(".calendar__grid")?.querySelector<HTMLButtonElement>(`[data-calendar-date="${next}"]`);
    if (!button) return;
    event.preventDefault();
    onSelectDate(next);
    button.focus();
  };

  return (
    <section
      className={`calendar ${animated ? "is-drag-animated" : ""}`}
      aria-label={t("{month}月历", { month: range.title })}
    >
      <div className="calendar__weekdays">
        {weekdays.map((label, index) => <span key={WEEKDAY_DATES[index]}>{label}</span>)}
      </div>
      <div className="calendar__grid">
        {days.map(({ date, day, dateLabel }) => {
          const items = byDate.get(date) ?? [];
          const oneOffs = agendaByDate.get(date) ?? [];
          const currentMonth = date.startsWith(range.monthKey);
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
                date === agendaDropDate ? "is-agenda-drag-over" : "",
                date === dropPulseDate ? "is-drop-pulse" : ""
              ].filter(Boolean).join(" ")}
              data-schedule-date={date}
              data-drop-label={t("释放以安排")}
              onDragOver={(event) => {
                if (!hasAgendaDragType(event.dataTransfer.types)) return;
                event.preventDefault(); event.dataTransfer.dropEffect = "move"; onAgendaDragOver?.(date);
              }}
              onDragLeave={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) onAgendaDragLeave?.(date); }}
              onDrop={(event) => {
                if (!hasAgendaDragType(event.dataTransfer.types)) return;
                event.preventDefault(); onAgendaDrop?.(event, date);
              }}
              onClick={() => onSelectDate(date)}
            >
              <button
                className="calendar-day__number"
                data-calendar-date={date}
                aria-label={t("选择 {date}", { date: dateLabel })}
                aria-pressed={date === selectedDate}
                aria-current={date === today ? "date" : undefined}
                tabIndex={date === selectedDate || (!selectedVisible && date === `${range.monthKey}-01`) ? 0 : -1}
                onKeyDown={(event) => selectWithKeyboard(event, date)}
                onClick={(event) => {
                  event.stopPropagation();
                  onSelectDate(date);
                }}
              >
                <time dateTime={date}>{day}</time>
              </button>
              {items.length + oneOffs.length > 0 && <span className="calendar-day__count"><span aria-hidden="true">{items.length + oneOffs.length}</span><span className="sr-only">{t("{count} 项安排", { count: items.length + oneOffs.length })}</span></span>}
              <div className="calendar-day__items">
                {oneOffs.map(item => {
                  const time = item.startMinute == null ? t("时间待定") : referenceClock(item.startMinute);
                  const duration = item.durationMinutes != null ? " · " + item.durationMinutes / 60 + " h" : item.endMinute == null ? " · " + t("结束时间待定") : "–" + referenceClock(item.endMinute);
                  return <button key={item.id} draggable className="schedule-chip schedule-chip--one-off" onDragStart={event => writeAgendaDrag(event.dataTransfer, item)} onClick={event => { event.stopPropagation(); onOpenRoutine?.(item); }} title={item.title + " · " + time + duration}><span className="schedule-chip__name">{item.title}</span><strong>{time}</strong></button>;
                })}
                {items.slice(0, 6).map((schedule) => {
                  const checkin = schedule.recurrenceTrackingMode === "checkin";
                  const submitted = schedule.status === "submitted";
                  const count = checkin ? submitted ? schedule.checkInItems.filter((item) => item.result === "completed").length : schedule.checkInItems.length : submitted ? schedule.actualNodeIds.length : schedule.targetNodeIds.length;
                  return (
                  <button
                    key={schedule.id}
                    className={`schedule-chip ${submitted ? "is-submitted" : ""}`}
                    style={{ "--chip": schedule.projectColor } as CSSProperties}
                    aria-label={t("打开 {name} 的安排：{date}", { name: schedule.projectName, date: dateLabel })}
                    title={t(submitted ? "{name}：已记录 {count} 项实际结果" : "{name}：{count} 项当日目标", { name: schedule.projectName, count })}
                    onClick={(event) => {
                      event.stopPropagation();
                      onOpenSchedule(schedule);
                    }}
                  >
                    <span className="schedule-chip__name">{schedule.projectName}</span>
                    <strong>{submitted && <svg viewBox="0 0 16 16" aria-hidden="true"><path d="m3 8 3 3 7-7" /></svg>}{t(checkin ? "{count} 项" : "{count} 节点", { count })}</strong>
                  </button>
                  );
                })}
                {items.length > 6 && <button className="calendar-day__more" aria-label={t("查看另外 {count} 项安排", { count: items.length - 6 })} onClick={(event) => { event.stopPropagation(); onSelectDate(date); }}>+{items.length - 6}</button>}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
