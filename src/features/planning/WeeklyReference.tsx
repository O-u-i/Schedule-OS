import { useEffect, useRef, useState, type CSSProperties, type DragEvent as ReactDragEvent, type FormEvent } from "react";
import { addDays, parseLocalDate, toLocalDateKey, todayKey, weekRange } from "../../shared/dates";
import { useI18n } from "../../shared/i18n";
import { GlideSelect } from "../../shared/components/GlideSelect";
import { buildReferenceWeek, REFERENCE_DAY_START, referenceClock, referenceDropTime, referencePeriodTop, type ReferencePeriod, type ReferenceTemplate } from "./weeklyReferenceDomain";
import { weeklyReferenceService } from "./weeklyReferenceService";
import type { PlanSnapshot } from "./types";
import { validAppointment } from "./viewDomain";
import { agendaService, type RoutineEvent } from "../routine/agendaService";
import { hasAgendaDragType, readAgendaDrag, writeAgendaDrag } from "../routine/agendaDrag";
import { RoutineAgendaPanel } from "../routine/RoutineAgendaPanel";
import { AgendaEventEditor } from "../routine/AgendaEventEditor";
import { agendaLocation } from "../routine/agendaNavigation";
import "./weekly-reference.css";

const TIME_FIELDS = [
  { key: "wake", label: "起床参考时间" }, { key: "lunch", label: "午餐参考时间" },
  { key: "dinner", label: "晚餐参考时间" }, { key: "walk", label: "散步参考时间" },
  { key: "exerciseStart", label: "健身与球类参考开始" },
  { key: "englishStart", label: "背英语偏好开始" }, { key: "quizStart", label: "周末小考偏好开始" }
] as const;
const WEEKDAYS = [1, 2, 3, 4, 5, 6, 7];
const WEEKDAY_DATE = "2026-01-05";
function withDay(template: ReferenceTemplate, key: "runningDays" | "fitnessDays" | "ballDays", day: number, checked: boolean): ReferenceTemplate {
  const days = new Set(template[key]);
  if (checked) days.add(day); else days.delete(day);
  return { ...template, [key]: [...days].sort() };
}

export function WeeklyReference({ snapshot, today = todayKey() }: { snapshot: Pick<PlanSnapshot, "constraints"> & Partial<Pick<PlanSnapshot, "nodes">>; today?: string }) {
  const { t, locale } = useI18n();
  const [anchor, setAnchor] = useState(() => agendaLocation(today).date);
  const [saved, setSaved] = useState(() => weeklyReferenceService.read());
  const [draft, setDraft] = useState(saved.template);
  const [editing, setEditing] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [detail, setDetail] = useState<{ date: string; period: ReferencePeriod } | null>(null);
  const [routineEvents, setRoutineEvents] = useState<RoutineEvent[]>([]);
  const [dropDate, setDropDate] = useState("");
  const [busy, setBusy] = useState(false);
  const [editingAgenda, setEditingAgenda] = useState<RoutineEvent | null>(null);
  const [openEventId, setOpenEventId] = useState(() => agendaLocation(today).eventId);
  const detailRef = useRef<HTMLDialogElement>(null);
  useEffect(() => { if (detail && !detailRef.current?.open) detailRef.current?.showModal(); }, [detail]);
  const dayBefore = (date: string) => toLocalDateKey(addDays(parseLocalDate(date), -1));
  const routineDay = (date: string, minute: number) => minute < REFERENCE_DAY_START ? dayBefore(date) : date;
  const plannedAppointments = (snapshot.nodes ?? [])
    .filter(node => node.node_type !== "container" && !["completed", "skipped"].includes(node.status) && node.appointment_start_minute != null && validAppointment(node))
    .map(node => ({ id: `plan-${node.id}`, date: routineDay(node.planned_start!, node.appointment_start_minute!), title: node.title, start: node.appointment_start_minute!, end: node.appointment_start_minute!, endUnknown: true, kind: "agenda" as const, lane: 0, lanes: 1 }));
  const agendaAppointments = routineEvents
    .filter(event => event.status === "scheduled" && event.scheduledDate !== null && event.startMinute !== null)
    .map(event => ({ id: event.id, date: routineDay(event.scheduledDate!, event.startMinute!), title: event.title, start: event.startMinute!, end: event.endMinute ?? event.startMinute!, endUnknown: event.endMinute === null, kind: "agenda" as const, lane: 0, lanes: 1 }));
  const routineEventIds = new Set(agendaAppointments.map(event => event.id));
  const days = buildReferenceWeek(snapshot.constraints, anchor, saved.template, [...plannedAppointments, ...agendaAppointments]);
  useEffect(() => {
    if (!openEventId) return;
    const untimed = routineEvents.find(item => item.id === openEventId && item.startMinute === null);
    if (untimed) { setEditingAgenda(untimed); setOpenEventId(""); return; }
    const match = days.flatMap(day => day.periods.map(period => ({ date: day.date, period }))).find(item => item.period.id === openEventId);
    if (match) { setDetail(match); setOpenEventId(""); }
  }, [days, openEventId, routineEvents]);
  const currentWeek = weekRange(parseLocalDate(today)).start;
  const hours = Array.from({ length: 25 }, (_, index) => (REFERENCE_DAY_START + index * 60) % 1440);
  const gridHeight = 1440 * .8;
  const save = (event: FormEvent) => {
    event.preventDefault(); setError("");
    try { weeklyReferenceService.save(draft); setSaved({ template: { ...draft }, warning: "" }); setEditing(false); setMessage("参考模板已保存到本机；运动时间仍只是可调整参考。未创建计划或打卡。"); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "参考模板未能保存；请保留当前页面后重试。"); }
  };
  const updateDayTime = (day: number, key: "wake" | "lunch" | "dinner", value: string) => {
    if (key === "wake") {
      const weekdayWake = { ...draft.weekdayWake };
      if (value) weekdayWake[day] = parseTime(value); else delete weekdayWake[day];
      setDraft({ ...draft, weekdayWake });
      return;
    }
    const weekdayMeals = { ...draft.weekdayMeals };
    const meals = { ...(weekdayMeals[day] ?? {}) };
    if (value) meals[key] = parseTime(value); else delete meals[key];
    if (Object.keys(meals).length) weekdayMeals[day] = meals; else delete weekdayMeals[day];
    setDraft({ ...draft, weekdayMeals });
  };
  const parseTime = (value: string) => { const [hour, minute] = value.split(":").map(Number); return hour * 60 + minute; };
  const localTime = (minute: number | undefined) => minute == null ? "" : referenceClock(minute);
  const kindLabel = (kind: ReferencePeriod["kind"]) => t(kind === "fixed" ? "已登记课表 / 固定时段" : kind === "agenda" ? "临时日程" : kind === "sleep" ? "睡眠与入睡缓冲" : kind === "exercise" ? "运动必要参考" : "可调整作息示例");
  const displayTitle = (period: ReferencePeriod) => period.kind === "fixed" || period.kind === "agenda" ? period.title : t(period.title);
  const dropOnDay = async (event: ReactDragEvent<HTMLDivElement>, date: string) => {
    const agenda = readAgendaDrag(event.dataTransfer);
    const rawTemplate = event.dataTransfer.getData("application/x-scheduleos-template-period");
    if (!agenda && !rawTemplate) return;
    event.preventDefault(); setDropDate(""); setError(""); setBusy(true);
    try {
      const bounds = event.currentTarget.getBoundingClientRect();
      const target = referenceDropTime(date, event.clientY - bounds.top);
      if (agenda) {
        const item = agenda;
        if (item.status === "pending") await agendaService.schedule(item.id, { ...target, endMinute: null, expectedUpdatedAt: item.updatedAt });
        else {
          const current = routineEvents.find(candidate => candidate.id === item.id);
          if (!current) throw new Error("临时事项已变化，请重新读取后再拖动。");
          const duration = current.durationMinutes ?? (current.endMinute == null ? null : current.endMinute - (current.startMinute ?? 0));
          const endMinute = duration == null ? null : target.startMinute + duration;
          if (endMinute != null && endMinute > 1440) throw new Error("这项临时日程不能跨越午夜，请放到当天更早的时段。");
          await agendaService.updateScheduled(item.id, { ...target, endMinute, ...(current.durationMinutes != null ? { durationMinutes: current.durationMinutes } : {}), title: current.title, expectedUpdatedAt: item.updatedAt });
        }
        setMessage("临时事项已安排到日历；它会从待排区移除并在两个视图中同步。");
      } else {
        const payload: unknown = JSON.parse(rawTemplate);
        if (!payload || typeof payload !== "object") throw new Error("参考模板拖放信息无效。");
        const item = payload as { id?: unknown; sourceDate?: unknown };
        if (typeof item.id !== "string" || typeof item.sourceDate !== "string") throw new Error("参考模板拖放信息无效。");
        if (target.date !== date) throw new Error("作息模板只能放在当日清醒时段；睡眠时间保持保护。");
        weeklyReferenceService.movePeriod(item.sourceDate, date, item.id, target.startMinute, snapshot.constraints);
        const updated = weeklyReferenceService.read();
        setSaved(updated); setDraft(updated.template);
        setMessage("参考模板时段已调整；固定课表和临时事项未修改。");
      }
    } catch (cause) { setError(cause instanceof Error ? cause.message : "拖放失败，请重新读取后重试。"); }
    finally { setBusy(false); }
  };

  return <section className="weekly-reference" aria-label={t("每周作息参考")}>
    <div className="weekly-reference-layout">
      <div className="weekly-reference-main">
    <header className="weekly-reference-header"><button className="plan-button" aria-expanded={editing} onClick={() => { setDraft(saved.template); setEditing(!editing); setMessage(""); setError(""); }}>{t("调整参考模板")}</button></header>
    {saved.warning && <p className="weekly-reference-warning" role="status">{t(saved.warning)}</p>}
    {message && <p className="weekly-reference-message" role="status">{t(message)}</p>}
    {error && <p className="weekly-reference-warning" role="alert">{t(error)}</p>}
    {editing && <form className="weekly-reference-editor" onSubmit={save}>
      <p>{t("模板只改变作息示例，不修改课表、临时日程、主本或打卡。睡眠至少9小时，入睡缓冲至少30分钟；运动示例不等同采用负荷。")}</p>
      <div className="weekly-reference-editor__general">{TIME_FIELDS.map(field => <label key={field.key}>{t(field.label)}<input required type="time" value={referenceClock(draft[field.key])} onChange={event => setDraft({ ...draft, [field.key]: parseTime(event.target.value) })} /></label>)}
        <label>{t("睡眠小时（至少9）")}<input type="number" min="9" max="12" step="0.5" value={draft.sleepMinutes / 60} onChange={event => setDraft({ ...draft, sleepMinutes: Number(event.target.value) * 60 })} /></label>
        <label>{t("入睡缓冲分钟（至少30）")}<input type="number" min="30" max="180" step="5" value={draft.sleepLatencyMinutes} onChange={event => setDraft({ ...draft, sleepLatencyMinutes: Number(event.target.value) })} /></label>
        <label>{t("早课预留准备分钟")}<input type="number" min="0" max="180" step="5" value={draft.preparationMinutes} onChange={event => setDraft({ ...draft, preparationMinutes: Number(event.target.value) })} /></label>
        <label>{t("跑步参考分钟/次")}<input type="number" min="15" max="180" step="15" value={draft.runningMinutes} onChange={event => setDraft({ ...draft, runningMinutes: Number(event.target.value) })} /></label>
        <label>{t("健身参考分钟/次")}<input type="number" min="15" max="180" step="15" value={draft.fitnessMinutes} onChange={event => setDraft({ ...draft, fitnessMinutes: Number(event.target.value) })} /></label>
        <label>{t("球类参考分钟/次")}<input type="number" min="15" max="180" step="15" value={draft.ballMinutes} onChange={event => setDraft({ ...draft, ballMinutes: Number(event.target.value) })} /></label>
        <label>{t("周末小考参考日")}<GlideSelect ariaLabel={t("周末小考参考日")} value={String(draft.quizDay)} onChange={event => setDraft({ ...draft, quizDay: Number(event.target.value) })}><option value={6}>{t("周六")}</option><option value={7}>{t("周日")}</option></GlideSelect></label>
        <label>{t("小考参考分钟（可调示例）")}<input type="number" min="15" max="180" step="15" value={draft.quizMinutes} onChange={event => setDraft({ ...draft, quizMinutes: Number(event.target.value) })} /></label>
      </div>
      <label>{t("长期待排参考备注")}<input maxLength={500} value={draft.pendingReference} onChange={event => setDraft({ ...draft, pendingReference: event.target.value })} /></label>
      <label>{t("仅本周待排参考备注")}<input maxLength={500} value={draft.weeklyReference} onChange={event => setDraft({ ...draft, weeklyReference: event.target.value, weeklyReferenceWeek: currentWeek })} /></label>
      <fieldset className="weekly-reference-day-overrides"><legend>{t("按星期覆盖起床与用餐时间；空白沿用通用时间")}</legend>{WEEKDAYS.map(day => {
        const weekday = new Intl.DateTimeFormat(locale, { weekday: "long" }).format(addDays(parseLocalDate(WEEKDAY_DATE), day - 1));
        return <div key={day}><strong>{weekday}</strong>{(["wake", "lunch", "dinner"] as const).map(key => <label key={key}>{t(key === "wake" ? "起床覆盖" : key === "lunch" ? "午餐覆盖" : "晚餐覆盖")}<input type="time" value={localTime(key === "wake" ? draft.weekdayWake[day] : draft.weekdayMeals[day]?.[key])} onChange={event => updateDayTime(day, key, event.target.value)} /></label>)}</div>;
      })}</fieldset>
      <fieldset className="weekly-reference-exercise-days"><legend>{t("每周运动参考日")}</legend>{(["runningDays", "fitnessDays", "ballDays"] as const).map(key => <div key={key}><strong>{t(key === "runningDays" ? "跑步（每周至少一次）" : key === "fitnessDays" ? "健身（每周至少一次）" : "球类（可选，不默认安排）")}</strong><div>{WEEKDAYS.map(day => <label key={day}><input type="checkbox" checked={draft[key].includes(day)} disabled={key !== "ballDays" && draft[key].length === 1 && draft[key].includes(day)} onChange={event => setDraft(withDay(draft, key, day, event.target.checked))} />{new Intl.DateTimeFormat(locale, { weekday: "short" }).format(addDays(parseLocalDate(WEEKDAY_DATE), day - 1))}</label>)}</div></div>)}</fieldset>
      <div className="weekly-reference-editor-actions"><button className="plan-button plan-button--primary" type="submit">{t("保存参考模板")}</button><button className="plan-button" type="button" onClick={() => { setEditing(false); setError(""); }}>{t("取消")}</button></div>
    </form>}
    {(saved.template.pendingReference || saved.template.weeklyReference && saved.template.weeklyReferenceWeek === days[0].date) && <aside className="weekly-reference-editor" aria-label={t("待排参考备注")}>
      {saved.template.pendingReference && <p>{saved.template.pendingReference}</p>}
      {saved.template.weeklyReference && saved.template.weeklyReferenceWeek === days[0].date && <p>{saved.template.weeklyReference}</p>}
      <a className="plan-link" href="#weekly-routine-agenda">{t("选择时间，添加一次性日程")}</a>
    </aside>}
    <div className="weekly-reference-toolbar"><div><button className="plan-button" onClick={() => setAnchor(toLocalDateKey(addDays(parseLocalDate(anchor), -7)))}>{t("上一周")}</button><button className="plan-button" onClick={() => setAnchor(today)}>{t("本周")}</button><button className="plan-button" onClick={() => setAnchor(toLocalDateKey(addDays(parseLocalDate(anchor), 7)))}>{t("下一周")}</button></div><strong>{days[0].date} — {days[6].date}</strong><div className="weekly-reference-legend"><span className="is-fixed">{t("已登记课表 / 固定时段")}</span><span className="is-suggestion">{t("可调整作息示例")}</span><span className="is-sleep">{t("睡眠与入睡缓冲")}</span><span className="is-agenda">{t("临时日程")}</span></div></div>
    <div className="weekly-reference-scroll" tabIndex={0} aria-label={t("七天作息参考表，可横向滚动")}><div role="table" aria-label={t("七天作息参考表")} className="weekly-reference-table">
      <div role="row" className="weekly-reference-head"><div role="columnheader">{t("时间")}</div>{days.map(day => <div role="columnheader" key={day.date} className={day.date === today ? "is-today" : ""}><strong>{new Intl.DateTimeFormat(locale, { weekday: "short" }).format(parseLocalDate(day.date))}</strong><time dateTime={day.date}>{day.date.slice(5).replace("-", "/")}</time></div>)}</div>
      {routineEvents.some(item => item.startMinute === null) && <div role="row" className="weekly-reference-untimed"><span role="rowheader">{t("时间待定")}</span>{days.map(day => <div role="cell" key={day.date}>{routineEvents.filter(item => item.scheduledDate === day.date && item.startMinute === null).map(item => <button key={item.id} type="button" className="routine-agenda__event" draggable={!busy} onDragStart={event => writeAgendaDrag(event.dataTransfer, item)} onDoubleClick={() => setEditingAgenda(item)} onKeyDown={event => { if (event.key === "Enter") setEditingAgenda(item); }}><strong>{item.title}</strong><span>{t("时间待定")}{item.durationMinutes != null ? ` · ${item.durationMinutes / 60} h` : ""}</span></button>)}</div>)}</div>}
      <div role="row" className="weekly-reference-body" style={{ height: gridHeight }}>
        <div role="rowheader" className="weekly-reference-hours">{hours.map((minute, index) => <span key={index} style={{ top: index * 48 }}>{referenceClock(minute)}</span>)}</div>
        {days.map(day => <div role="cell" aria-label={day.date} key={day.date} data-reference-date={day.date} className={`weekly-reference-day${day.date === today ? " is-today" : ""}${dropDate === day.date ? " is-drop-target" : ""}`}
            onDragOver={event => { if (hasAgendaDragType(event.dataTransfer.types) || [...event.dataTransfer.types].includes("application/x-scheduleos-template-period")) { event.preventDefault(); event.dataTransfer.dropEffect = "move"; setDropDate(day.date); } }}
          onDragLeave={event => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDropDate(""); }}
          onDrop={event => void dropOnDay(event, day.date)}>
          {day.periods.map(period => {
            const agenda = routineEvents.find(item => item.id === period.id);
            const canDrag = Boolean(agenda) || period.kind === "suggestion" || period.kind === "exercise";
            const visualStart = period.start < REFERENCE_DAY_START ? period.start + 1440 : period.start;
            const visualEnd = period.start < REFERENCE_DAY_START || period.end < REFERENCE_DAY_START ? period.end + 1440 : period.end;
            const top = referencePeriodTop(period.start);
            const height = Math.min(gridHeight - top, Math.max(period.endUnknown ? 15 : 1, (visualEnd - visualStart) * .8));
            return <button type="button"
            className={`weekly-reference-period is-${period.kind}${period.end - period.start < 75 ? " is-short" : ""}`}
            key={period.id} draggable={canDrag && !busy} aria-haspopup={period.kind === "agenda" && routineEventIds.has(period.id) ? undefined : "dialog"}
            onDragStart={event => {
              if (agenda) writeAgendaDrag(event.dataTransfer, agenda);
              else { event.dataTransfer.setData("application/x-scheduleos-template-period", JSON.stringify({ id: period.id, sourceDate: day.date })); event.dataTransfer.effectAllowed = "move"; }
            }}
            onClick={() => {
              setDetail({ date: day.date, period });
            }}
            onDoubleClick={() => { if (agenda) { detailRef.current?.close(); setDetail(null); setEditingAgenda(agenda); } }}
            style={{ top, height, left: `calc(${period.lane / period.lanes * 100}% + 3px)`, width: `calc(${100 / period.lanes}% - 6px)` } as CSSProperties}
            title={`${kindLabel(period.kind)} · ${displayTitle(period)} · ${referenceClock(period.start)}${period.endUnknown ? ` · ${t("结束时间待定")}` : `–${referenceClock(period.end)}`}`}>
            <strong>{displayTitle(period)}</strong>
            <time>{referenceClock(period.start)}{period.endUnknown ? ` · ${t("结束时间待定")}` : <><span>–</span><wbr /><span>{referenceClock(period.end)}</span></>}</time>
          </button>;
          })}
        </div>)}
      </div>
    </div></div>
    {detail && <dialog ref={detailRef} className="weekly-reference-detail" aria-labelledby="weekly-reference-detail-title" onClose={() => setDetail(null)}><h3 id="weekly-reference-detail-title">{t("详情")}</h3><p><time dateTime={detail.date}>{detail.date}</time></p><p className="weekly-reference-detail-kind">{kindLabel(detail.period.kind)}</p><p className="weekly-reference-detail-name">{displayTitle(detail.period)}</p><p><time>{referenceClock(detail.period.start)}{detail.period.endUnknown ? ` · ${t("结束时间待定")}` : `–${referenceClock(detail.period.end)}`}</time></p>{routineEventIds.has(detail.period.id) && <button className="plan-button" type="button" onClick={() => { const item = routineEvents.find(event => event.id === detail.period.id); if (item) { detailRef.current?.close(); setDetail(null); setEditingAgenda(item); } }}>{t("调整时间与时长")}</button>}{routineEventIds.has(detail.period.id) && <button className="plan-button" type="button" disabled={busy} onClick={() => { const item = routineEvents.find(event => event.id === detail.period.id); if (item) void agendaService.cancel(item.id, item.updatedAt).then(() => { setMessage("临时日程已取消并保留记录。"); detailRef.current?.close(); }).catch(cause => setError(cause instanceof Error ? cause.message : "临时日程取消失败，请重试。")); }}>{t("取消临时日程")}</button>}<button className="plan-button" type="button" onClick={() => detailRef.current?.close()}>{t("关闭")}</button></dialog>}
    <div className="weekly-reference-notes">{days.some(day => day.earlyStart) && <p>{t("早课日已按准备时长提前起床，并向前保护至少9小时睡眠与入睡缓冲。")}</p>}{days.some(day => day.overlaps) && <p className="weekly-reference-warning">{t("有时间冲突，已并排保留；请核对课表、睡眠与临时日程。")}</p>}{days.filter(day => day.unavailable.length > 0).map(day => <p key={day.date}>{day.date}: {t("请另择时间")} — {day.unavailable.map(title => t(title)).join(locale === "en" ? ", " : "、")}</p>)}<p>{t("运动时间为可调整参考，不计入已采用周承诺。空白不代表可用容量。课表不会生成周期安排或打卡。")}</p></div>
      </div>
      <aside className="weekly-reference-dock" id="weekly-routine-agenda" aria-label={t("临时日程与作息打卡")}>
        <RoutineAgendaPanel startDate={days[0].date} endDate={toLocalDateKey(addDays(parseLocalDate(days[6].date), 1))} selectedDate={days.find(day => day.date === anchor)?.date ?? days[0].date} onEventsChange={setRoutineEvents} showScheduledEvents={false} />
      </aside>
    </div>
    {editingAgenda && <AgendaEventEditor item={editingAgenda} date={editingAgenda.scheduledDate ?? anchor} onClose={() => setEditingAgenda(null)} />}
  </section>;
}
