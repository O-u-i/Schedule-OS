import { hasDesktopBridge } from "../../infrastructure/platform/runtime";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { todayKey } from "../../shared/dates";
import { useI18n } from "../../shared/i18n";
import type { RoutineEvent } from "./agendaService";
import { agendaService } from "./agendaService";
import { writeAgendaDrag } from "./agendaDrag";
import { referenceClock } from "../planning/weeklyReferenceDomain";
import { agendaLink } from "./agendaNavigation";
import { AgendaEventEditor } from "./AgendaEventEditor";
import { observeAgendaRevision } from "./observeAgendaRevision";
import "./routine-agenda.css";

interface Props { startDate: string; endDate: string; selectedDate: string; scope?: "day" | "range"; openEventId?: string; onEventOpened?: () => void; onEventsChange?: (events: RoutineEvent[]) => void; showScheduledEvents?: boolean }
export function RoutineAgendaPanel({ startDate, endDate, selectedDate, scope = "range", openEventId, onEventOpened, onEventsChange, showScheduledEvents = true }: Props) {
  const { t } = useI18n();
  const [pending, setPending] = useState<RoutineEvent[]>([]);
  const [events, setEvents] = useState<RoutineEvent[]>([]);
  const [checkin, setCheckin] = useState<string | null>(null);
  const [pendingTitle, setPendingTitle] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [editor, setEditor] = useState<{ item?: RoutineEvent } | null>(null);
  const requestId = useRef(0);
  const alive = useRef(true);
  const rangeKey = `${startDate}/${endDate}/${selectedDate}`;
  const activeRange = useRef(rangeKey);
  activeRange.current = rangeKey;
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  const reload = useCallback(async () => {
    const request = ++requestId.current;
    const [nextPending, nextEvents, nextCheckin] = await Promise.all([
      agendaService.listPending(), agendaService.listRange(startDate, endDate), agendaService.getCheckin(selectedDate)
    ]);
    if (!alive.current || request !== requestId.current || rangeKey !== activeRange.current) return false;
    setPending(nextPending); setEvents(nextEvents); setCheckin(nextCheckin); onEventsChange?.(nextEvents);
    return true;
  }, [endDate, onEventsChange, rangeKey, selectedDate, startDate]);

  useEffect(() => {
    if (!hasDesktopBridge()) return;
    void reload().catch(cause => { if (alive.current && activeRange.current === rangeKey) setError(cause instanceof Error ? cause.message : t("临时日程读取失败。")); });
    return observeAgendaRevision(reload);
  }, [rangeKey, reload, t]);
  useEffect(() => {
    const onChange = (event: Event) => {
      if ((event as CustomEvent<{ entity?: string }>).detail?.entity === "schedule") {
        void reload().catch(cause => setError(cause instanceof Error ? cause.message : t("临时日程读取失败。")));
      }
    };
    window.addEventListener("personal-schedule-data-changed", onChange);
    return () => window.removeEventListener("personal-schedule-data-changed", onChange);
  }, [reload, t]);
  const reset = () => { setPendingTitle(""); setError(""); };
  const run = async (action: () => Promise<void>, success: string) => {
    setBusy(true); setError(""); setMessage("");
    let saved = false;
    try { await action(); saved = true; if (await reload()) { setMessage(t(success)); reset(); } }
    catch (cause) { if (cause instanceof Error && cause.name === "AgendaSavedError") setPendingTitle(""); setError(saved ? t("已保存，但列表刷新失败；请重新打开页面核对，勿重复添加。") : cause instanceof Error ? cause.message : t("操作失败，请重试。")); }
    finally { setBusy(false); }
  };
  const createPending = (event: FormEvent) => {
    event.preventDefault(); void run(async () => { await agendaService.createPending(pendingTitle); }, "临时事项已加入待排区。");
  };
  useEffect(() => {
    if (!openEventId || !events.some(event => event.id === openEventId)) return;
    document.getElementById(`routine-event-${openEventId}`)?.focus();
    onEventOpened?.();
  }, [events, onEventOpened, openEventId]);
  const visibleEvents = scope === "day" ? events.filter(item => item.scheduledDate === selectedDate) : events;
  const submitCheckin = () => void run(() => agendaService.checkIn(selectedDate), "本日作息打卡已记录。");

  return <section className="routine-agenda" aria-label={t("临时日程与作息打卡")}>
    <header className="routine-agenda__header"><div><h2>{t("临时日程")}</h2></div>
      {selectedDate === todayKey() && <div className="routine-agenda__checkin">{checkin ? <span role="status">{t("作息已打卡")}</span> : <button className="button button--primary" type="button" disabled={busy || !hasDesktopBridge()} onClick={submitCheckin}>{t("完成本日作息打卡")}</button>}</div>}
    </header>
    {error && <p className="routine-agenda__error" role="alert">{t(error)}</p>}
    {message && <p className="routine-agenda__message" role="status">{message}</p>}
    <div className="routine-agenda__compose"><form onSubmit={createPending}><label>{t("新建临时事项")}<input value={pendingTitle} onChange={event => setPendingTitle(event.target.value)} maxLength={500} required /></label><button type="submit" className="button button--primary" disabled={busy || !hasDesktopBridge()}>{t("添加")}</button></form><button className="routine-agenda__schedule button" type="button" disabled={busy || !hasDesktopBridge()} onClick={() => setEditor({})}>{t("安排临时日程")}</button></div>
    <div className={`routine-agenda__columns${showScheduledEvents ? " has-scheduled" : ""}`}>
      <section aria-label={t("待排临时事项")}><h3>{t("待排临时事项")} <span>{pending.length}</span></h3>{pending.length === 0 ? <p className="routine-agenda__empty">{t("没有待排事项")}</p> : <ul>{pending.map(item => <li key={item.id}><button type="button" className="routine-agenda__event" draggable={!busy} aria-label={item.title} title={t("拖到日历日期默认 09:00；周参考按半小时定位")} onDragStart={event => writeAgendaDrag(event.dataTransfer, item)}><strong>{item.title}</strong></button></li>)}</ul>}</section>
      {showScheduledEvents && <section aria-label={t("对应日期的临时日程")}><h3>{t("对应日期的临时日程")} <span>{visibleEvents.length}</span></h3>{visibleEvents.length === 0 ? <p className="routine-agenda__empty">{t("所选时间范围内没有临时日程")}</p> : <ul>{visibleEvents.map(item => <li key={item.id}><button id={`routine-event-${item.id}`} type="button" draggable={scope !== "day"} className="routine-agenda__event" onDoubleClick={() => setEditor({ item })} onDragStart={event => writeAgendaDrag(event.dataTransfer, item)}><strong>{item.title}</strong><span>{item.scheduledDate} {item.startMinute == null ? t("时间待定") : referenceClock(item.startMinute)}{item.durationMinutes != null ? ` · ${item.durationMinutes / 60} h` : item.endMinute == null ? ` · ${t("结束时间待定")}` : `–${referenceClock(item.endMinute)}`}</span></button><a className="routine-agenda__link" href={agendaLink(scope === "day" ? "weekly" : "calendar", item.scheduledDate!, item.id)}>{t(scope === "day" ? "在周参考中查看" : "在日历中查看")}</a><button className="routine-agenda__cancel" type="button" disabled={busy} onClick={() => void run(() => agendaService.cancel(item.id, item.updatedAt), "临时日程已取消并保留记录。")}>{t("取消临时日程")}</button></li>)}</ul>}</section>}
    </div>
    {editor && <AgendaEventEditor item={editor.item} date={selectedDate} onClose={() => setEditor(null)} />}
  </section>;
}
