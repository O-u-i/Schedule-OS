import { hasDesktopBridge } from "../../infrastructure/platform/runtime";
import { useEffect, useState, type FormEvent } from "react";
import { todayKey } from "../../shared/dates";
import { useI18n } from "../../shared/i18n";
import { agendaService, type RoutineEvent } from "../routine/agendaService";
import { observeAgendaRevision } from "../routine/observeAgendaRevision";
import "../routine/routine-agenda.css";

// The month calendar retains its drag-capable agenda panel; the weekly dock uses the editor only.
export function WeeklyReferenceAgendaDock({ startDate, endDate, selectedDate, onEventsChange, onEdit }: {
  startDate: string;
  endDate: string;
  selectedDate: string;
  onEventsChange: (events: RoutineEvent[]) => void;
  onEdit: (item?: RoutineEvent) => void;
}) {
  const { t } = useI18n();
  const [pending, setPending] = useState<RoutineEvent[]>([]);
  const [checkin, setCheckin] = useState<{ date: string; recordedAt: string | null } | null>(null);
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [actionError, setActionError] = useState("");
  const [message, setMessage] = useState("");
  const native = hasDesktopBridge();

  useEffect(() => {
    if (!native) return;
    let active = true;
    let request = 0;
    const reload = async () => {
      const current = ++request;
      try {
        const [nextPending, events, recordedAt] = await Promise.all([
          agendaService.listPending(), agendaService.listRange(startDate, endDate), agendaService.getCheckin(selectedDate)
        ]);
        if (!active || current !== request) return false;
        setPending(nextPending);
        setCheckin({ date: selectedDate, recordedAt });
        onEventsChange(events);
        setLoadError("");
        return true;
      } catch (cause) {
        if (active && current === request) setLoadError(cause instanceof Error ? cause.message : "临时日程读取失败。");
        return false;
      }
    };
    const onChange = (event: Event) => {
      if ((event as CustomEvent<{ entity: string }>).detail?.entity === "schedule") void reload();
    };
    window.addEventListener("personal-schedule-data-changed", onChange);
    const stopObserving = observeAgendaRevision(reload);
    void reload();
    return () => { active = false; stopObserving(); window.removeEventListener("personal-schedule-data-changed", onChange); };
  }, [endDate, native, onEventsChange, selectedDate, startDate]);

  const run = async (action: () => Promise<unknown>, success: string, clearTitle = false) => {
    setBusy(true); setActionError(""); setMessage("");
    try {
      await action();
      if (clearTitle) setTitle("");
      setMessage(success);
    } catch (cause) {
      if (clearTitle && cause instanceof Error && cause.name === "AgendaSavedError") setTitle("");
      setActionError(cause instanceof Error ? cause.message : "操作失败，请重试。");
    } finally { setBusy(false); }
  };
  const addPending = (event: FormEvent) => {
    event.preventDefault();
    void run(() => agendaService.createPending(title), "临时事项已加入待排区。", true);
  };

  return <aside className="weekly-reference-dock" id="weekly-routine-agenda" aria-label={t("临时日程与作息打卡")}>
    <section className="routine-agenda">
      <header className="routine-agenda__header">
        <h2>{t("临时日程")}</h2>
        {selectedDate === todayKey() && <div className="routine-agenda__checkin">
          {checkin?.date === selectedDate && checkin.recordedAt ? <span role="status">{t("作息已打卡")}</span> :
            <button className="button button--primary" type="button" disabled={busy || !native} onClick={() => void run(() => agendaService.checkIn(selectedDate), "本日作息打卡已记录。")}>{t("完成本日作息打卡")}</button>}
        </div>}
      </header>
      {loadError && <p className="routine-agenda__error" role="alert">{t(loadError)}</p>}
      {actionError && <p className="routine-agenda__error" role="alert">{t(actionError)}</p>}
      {message && <p className="routine-agenda__message" role="status">{t(message)}</p>}
      <div className="routine-agenda__compose">
        <form onSubmit={addPending}>
          <label>{t("新建临时事项")}<input value={title} onChange={event => setTitle(event.target.value)} maxLength={500} required /></label>
          <button className="button button--primary" type="submit" disabled={busy || !native}>{t("添加")}</button>
        </form>
        <button className="routine-agenda__schedule button" type="button" disabled={busy || !native} onClick={() => onEdit()}>{t("安排临时日程")}</button>
      </div>
      <div className="routine-agenda__columns">
        <section aria-label={t("待排临时事项")}>
          <h3>{t("待排临时事项")} <span>{pending.length}</span></h3>
          {pending.length === 0 ? <p className="routine-agenda__empty">{t("没有待排事项")}</p> :
            <ul>{pending.map(item => <li key={item.id}>
              <button className="routine-agenda__event" type="button" draggable={false} aria-haspopup="dialog" aria-label={item.title}
                disabled={busy} onClick={() => onEdit(item)}>
                <strong>{item.title}</strong><span>{t("选择时间安排一次")}</span>
              </button>
            </li>)}</ul>}
        </section>
      </div>
    </section>
  </aside>;
}
