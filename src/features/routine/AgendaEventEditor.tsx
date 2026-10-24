import { useEffect, useRef, useState, type FormEvent } from "react";
import { useI18n } from "../../shared/i18n";
import { agendaService, type RoutineEvent } from "./agendaService";
import { referenceClock } from "../planning/weeklyReferenceDomain";
import "./routine-agenda.css";

export function AgendaEventEditor({ item, date, onClose, onSaved }: { item?: RoutineEvent; date: string; onClose: () => void; onSaved?: () => void }) {
  const { t } = useI18n();
  const dialog = useRef<HTMLDialogElement>(null);
  const [name, setName] = useState(item?.title ?? "");
  const [scheduledDate, setDate] = useState(item?.scheduledDate ?? date);
  const [start, setStart] = useState(item?.startMinute == null ? "" : referenceClock(item.startMinute));
  const oldDuration = item?.durationMinutes ?? (item?.endMinute != null && item.startMinute != null ? item.endMinute - item.startMinute : null);
  const [hours, setHours] = useState(item ? oldDuration == null ? "" : String(oldDuration / 60) : "0.5");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  useEffect(() => { dialog.current?.showModal(); }, []);
  const save = async (event: FormEvent) => {
    event.preventDefault(); setBusy(true); setError("");
    try {
      const startMinute = start ? Number(start.slice(0, 2)) * 60 + Number(start.slice(3)) : null;
      const input = { title: name, date: scheduledDate, startMinute, endMinute: null, durationMinutes: hours ? Number(hours) * 60 : null };
      if (!item) await agendaService.createScheduled(input);
      else if (item.status === "pending") await agendaService.schedule(item.id, { ...input, expectedUpdatedAt: item.updatedAt });
      else await agendaService.updateScheduled(item.id, { ...input, expectedUpdatedAt: item.updatedAt });
      onSaved?.(); onClose();
    } catch (cause) { if (cause instanceof Error && cause.name === "AgendaSavedError") { setSaved(true); onSaved?.(); } setError(cause instanceof Error ? cause.message : t("临时日程保存失败，请重试。")); }
    finally { setBusy(false); }
  };
  return <dialog ref={dialog} className="routine-agenda-editor" aria-labelledby="agenda-editor-title" onCancel={event => { if (busy) event.preventDefault(); }} onClose={onClose}>
    <form onSubmit={event => void save(event)}>
      <h3 id="agenda-editor-title">{t("临时日程编辑")}</h3>
      <label>{t("事项名称")}<input value={name} onChange={event => setName(event.target.value)} maxLength={500} required /></label>
      <label>{t("日期")}<input type="date" value={scheduledDate} onChange={event => setDate(event.target.value)} required /></label>
      <label>{t("开始时间（可稍后设置）")}<input type="time" step={1800} value={start} onChange={event => setStart(event.target.value)} /></label>
      <label>{t("时长（小时）")}<input type="number" min={0.5} max={24} step={0.5} value={hours} onChange={event => setHours(event.target.value)} /></label>
      {error && <p className="routine-agenda__error" role="alert">{t(error)}</p>}
      <footer><button className="button" type="button" disabled={busy} onClick={onClose}>{t(saved ? "关闭" : "取消")}</button><button className="button button--primary" disabled={busy || saved}>{t("保存临时日程")}</button></footer>
    </form>
  </dialog>;
}
