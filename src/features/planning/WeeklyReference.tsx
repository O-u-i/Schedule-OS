import { useEffect, useRef, useState } from "react";
import { isTauri } from "@tauri-apps/api/core";
import { addDays, parseLocalDate, toLocalDateKey, todayKey } from "../../shared/dates";
import { useI18n } from "../../shared/i18n";
import { buildLegacyReferenceWeek, buildReferenceWeek, copyLegacyReferenceBlocks, referenceClock, type ReferenceBlock, type ReferencePeriod } from "./weeklyReferenceDomain";
import { weeklyReferenceService } from "./weeklyReferenceService";
import { WeeklyReferenceTemplateEditor } from "./WeeklyReferenceTemplateEditor";
import { WeeklyReferenceAgendaDock } from "./WeeklyReferenceAgendaDock";
import type { PlanSnapshot } from "./types";
import { validAppointment } from "./viewDomain";
import { agendaService, type RoutineEvent } from "../routine/agendaService";
import { AgendaEventEditor } from "../routine/AgendaEventEditor";
import { agendaLocation } from "../routine/agendaNavigation";
import "./weekly-reference.css";

const PIXELS_PER_MINUTE = 0.8;
const HOURS = Array.from({ length: 25 }, (_, hour) => hour * 60);
const KIND_LABEL: Record<ReferencePeriod["kind"], string> = {
  fixed: "已登记课表 / 固定时段",
  agenda: "临时日程",
  sleep: "睡眠与入睡缓冲",
  exercise: "运动必要参考",
  suggestion: "可调整作息示例",
  template: "自定义参考时段"
};
const weeklyEnglish: Record<string, string> = {
  "转换本周旧模板": "Convert this legacy week",
  "查看旧模板": "View legacy template",
  "返回自定义模板": "Back to custom template",
  "旧模板只读。转换会将本周显示的参考时段复制为每周模板，不包含固定时段或临时日程。旧数据原样保留。": "The legacy template is read-only. Converting copies the reference periods shown this week into a repeating weekly template. Fixed periods and one-time events are excluded; the original data is kept.",
  "自定义参考时段": "Custom reference periods",
  "暂无参考时段": "No reference periods",
  "添加参考时段": "Add reference period",
  "新参考时段": "New reference period",
  "开始时间": "Start time",
  "结束时间": "End time",
  "结束于当天午夜（24:00）": "End at midnight (24:00)",
  "停放参考时段": "Park reference period",
  "恢复参考时段": "Restore reference period",
  "已停放": "Parked",
  "模板不会更改固定时段、临时日程或打卡。": "The template does not change fixed periods, one-time events, or check-ins.",
  "请输入参考时段名称。": "Enter a name for the reference period.",
  "请至少选择一个星期。": "Select at least one day of the week.",
  "参考时段数据无效，请核对名称、星期与时间。": "Check the reference period names, weekdays, and times.",
  "无法读取旧参考模板，原内容已保留。": "Could not read the legacy template. Its original content is preserved.",
  "无法读取自定义参考模板，原内容已保留。": "Could not read the custom template. Its original content is preserved.",
  "参考模板已变化或无法读取，请重新打开后核对。": "The reference template has changed or could not be read. Reopen this view to check it.",
  "有时间冲突，重叠时段已并排显示。": "Overlapping periods are shown side by side.",
  "空白不代表可用容量。": "Blank space is not verified availability."
};

export function WeeklyReference({ snapshot, today = todayKey() }: { snapshot: Pick<PlanSnapshot, "constraints"> & Partial<Pick<PlanSnapshot, "nodes">>; today?: string }) {
  const { t: translate, locale } = useI18n();
  const t = (source: string, params?: Record<string, string>) => {
    const translated = translate(source, params);
    return locale === "en" && translated === source && Object.hasOwn(weeklyEnglish, source) ? weeklyEnglish[source] : translated;
  };
  const [anchor, setAnchor] = useState(() => agendaLocation(today).date);
  const desktop = isTauri();
  const [saved, setSaved] = useState(() => desktop
    ? { blocks: null, legacy: null, warning: "", revision: null }
    : weeklyReferenceService.readLocal());
  const [templateReady, setTemplateReady] = useState(!desktop);
  const [showLegacy, setShowLegacy] = useState(false);
  const [editingTemplate, setEditingTemplate] = useState<{ blocks: ReferenceBlock[]; blockId: string | null } | null>(null);
  const [message, setMessage] = useState("");
  const [detail, setDetail] = useState<{ date: string; period: ReferencePeriod } | null>(null);
  const [routineEvents, setRoutineEvents] = useState<RoutineEvent[]>([]);
  const [cancelling, setCancelling] = useState(false);
  const [agendaError, setAgendaError] = useState("");
  const [editingAgenda, setEditingAgenda] = useState<{ item?: RoutineEvent } | null>(null);
  const [openEventId, setOpenEventId] = useState(() => agendaLocation(today).eventId);
  const detailRef = useRef<HTMLDialogElement>(null);
  const templateButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!desktop) return;
    let active = true;
    void weeklyReferenceService.load().then(value => {
      if (!active) return;
      setSaved(value);
      setTemplateReady(true);
    }).catch(() => {
      if (active) setSaved(previous => ({ ...previous, warning: "无法读取自定义参考模板，原内容已保留。" }));
    });
    return () => { active = false; };
  }, [desktop]);
  useEffect(() => { if (detail && !detailRef.current?.open) detailRef.current?.showModal(); }, [detail]);
  const plannedAppointments = (snapshot.nodes ?? [])
    .filter(node => node.node_type !== "container" && !["completed", "skipped"].includes(node.status) && node.appointment_start_minute != null && validAppointment(node))
    .map(node => ({ id: `plan-${node.id}`, date: node.planned_start!, title: node.title, start: node.appointment_start_minute!, end: node.appointment_start_minute!, endUnknown: true, kind: "agenda" as const, lane: 0, lanes: 1 }));
  const agendaAppointments = routineEvents
    .filter(event => event.status === "scheduled" && event.scheduledDate !== null && event.startMinute !== null)
    .map(event => ({ id: event.id, date: event.scheduledDate!, title: event.title, start: event.startMinute!, end: event.endMinute ?? event.startMinute!, endUnknown: event.endMinute === null, kind: "agenda" as const, lane: 0, lanes: 1 }));
  const appointments = [...plannedAppointments, ...agendaAppointments];
  const legacyDays = saved.legacy && (saved.blocks === null || showLegacy) ? buildLegacyReferenceWeek(snapshot.constraints, anchor, saved.legacy, appointments) : null;
  const canConvertLegacy = Boolean(legacyDays) && saved.blocks === null;
  const convertingLegacy = canConvertLegacy && editingTemplate !== null;
  const days = legacyDays ?? buildReferenceWeek(snapshot.constraints, anchor, saved.blocks ?? [], appointments);
  const weekStart = days[0].date;
  const weekEnd = days[6].date;
  const fullWeekday = new Intl.DateTimeFormat(locale, { weekday: "long" });
  const shortWeekday = new Intl.DateTimeFormat(locale, { weekday: "short" });
  const detailAgenda = detail?.period.kind === "agenda" ? routineEvents.find(event => event.id === detail.period.id && event.status === "scheduled") : undefined;
  useEffect(() => {
    if (!openEventId) return;
    const item = routineEvents.find(event => event.id === openEventId && event.status === "scheduled");
    if (!item) return;
    if (item.startMinute === null) {
      setEditingAgenda({ item });
      setOpenEventId("");
      return;
    }
    const day = days.find(day => day.date === item.scheduledDate);
    const period = day?.periods.find(period => period.kind === "agenda" && period.id === item.id);
    if (day && period) { setDetail({ date: day.date, period }); setOpenEventId(""); }
  }, [days, openEventId, routineEvents]);
  const openTemplate = (blockId: string | null = null) => {
    setMessage("");
    const blocks = canConvertLegacy && legacyDays ? copyLegacyReferenceBlocks(legacyDays).map(block => ({ ...block, title: t(block.title) })) : saved.blocks ?? [];
    setEditingTemplate({ blocks, blockId });
  };
  const closeTemplate = () => {
    setEditingTemplate(null);
    templateButton.current?.focus();
  };
  const saveTemplate = async (blocks: ReferenceBlock[]) => {
    const revision = await weeklyReferenceService.save(blocks, saved.revision);
    setSaved({ ...saved, blocks, revision });
    closeTemplate();
    setMessage("参考模板已保存到本机，未创建打卡任务。");
  };
  const displayTitle = (period: ReferencePeriod) => ["fixed", "agenda", "template"].includes(period.kind) ? period.title : t(period.title);
  const periodTime = (period: ReferencePeriod) => `${referenceClock(period.start)}${period.endUnknown ? ` · ${t("结束时间待定")}` : `–${referenceClock(period.end)}`}`;
  const closeDetail = () => {
    setAgendaError("");
    detailRef.current?.close();
    setDetail(null);
  };
  const cancelAgenda = async (item: RoutineEvent) => {
    setCancelling(true);
    setAgendaError("");
    try {
      await agendaService.cancel(item.id, item.updatedAt);
      setMessage("临时日程已取消并保留记录。");
      closeDetail();
    } catch (cause) {
      setAgendaError(cause instanceof Error ? cause.message : "操作失败，请重试。");
    } finally { setCancelling(false); }
  };

  return <section className="weekly-reference" aria-label={t("每周作息参考")}>
    <div className="weekly-reference-layout">
      <div className="weekly-reference-main">
        <header className="weekly-reference-header">
          {(!legacyDays || canConvertLegacy) && <button ref={templateButton} className="plan-button" type="button" disabled={!templateReady} aria-expanded={Boolean(editingTemplate)}
            onClick={() => editingTemplate ? closeTemplate() : openTemplate()}>{t(canConvertLegacy ? "转换本周旧模板" : "调整参考模板")}</button>}
          {saved.legacy && saved.blocks !== null && <button className="plan-button" type="button" disabled={Boolean(editingTemplate)}
            onClick={() => setShowLegacy(!showLegacy)}>{t(showLegacy ? "返回自定义模板" : "查看旧模板")}</button>}
        </header>
        {saved.warning && <p className="weekly-reference-warning" role="status">{t(saved.warning)}</p>}
        {message && <p className="weekly-reference-message" role="status">{t(message)}</p>}
        {canConvertLegacy && <p className="weekly-reference-helper">{t("旧模板只读。转换会将本周显示的参考时段复制为每周模板，不包含固定时段或临时日程。旧数据原样保留。")}</p>}
        {editingTemplate && <WeeklyReferenceTemplateEditor
          blocks={editingTemplate.blocks} initialBlockId={editingTemplate.blockId}
          weekdays={days.map(day => fullWeekday.format(parseLocalDate(day.date)))} t={t}
          onSave={saveTemplate} onClose={closeTemplate}
        />}
        {saved.legacy && (saved.legacy.pendingReference || (saved.legacy.weeklyReference && saved.legacy.weeklyReferenceWeek === weekStart)) &&
          <aside className="weekly-reference-editor" aria-label={t("待排参考备注")}>
            {saved.legacy.pendingReference && <p>{saved.legacy.pendingReference}</p>}
            {saved.legacy.weeklyReference && saved.legacy.weeklyReferenceWeek === weekStart && <p>{saved.legacy.weeklyReference}</p>}
          </aside>}
        <div className="weekly-reference-toolbar">
          <div>
            <button className="plan-button" type="button" disabled={convertingLegacy} onClick={() => setAnchor(toLocalDateKey(addDays(parseLocalDate(anchor), -7)))}>{t("上一周")}</button>
            <button className="plan-button" type="button" disabled={convertingLegacy} onClick={() => setAnchor(today)}>{t("本周")}</button>
            <button className="plan-button" type="button" disabled={convertingLegacy} onClick={() => setAnchor(toLocalDateKey(addDays(parseLocalDate(anchor), 7)))}>{t("下一周")}</button>
          </div>
          <strong>{weekStart} — {weekEnd}</strong>
          <div className="weekly-reference-legend">
            <span className="is-fixed">{t(KIND_LABEL.fixed)}</span>
            {legacyDays ? <><span className="is-suggestion">{t(KIND_LABEL.suggestion)}</span><span className="is-sleep">{t(KIND_LABEL.sleep)}</span></> : <span className="is-template">{t(KIND_LABEL.template)}</span>}
            <span className="is-agenda">{t(KIND_LABEL.agenda)}</span>
          </div>
        </div>
        <div className="weekly-reference-scroll" tabIndex={0} aria-label={t("七天作息参考表，可横向滚动")}>
          <div role="table" aria-label={t("七天作息参考表")} className="weekly-reference-table">
            <div role="row" className="weekly-reference-head">
              <div role="columnheader">{t("时间")}</div>
              {days.map(day => <div role="columnheader" key={day.date} className={day.date === today ? "is-today" : ""}>
                <strong>{shortWeekday.format(parseLocalDate(day.date))}</strong>
                <time dateTime={day.date}>{day.date.slice(5).replace("-", "/")}</time>
              </div>)}
            </div>
            {routineEvents.some(item => item.status === "scheduled" && item.startMinute === null && item.scheduledDate && item.scheduledDate >= weekStart && item.scheduledDate <= weekEnd) &&
              <div role="row" className="weekly-reference-untimed">
                <span role="rowheader">{t("时间待定")}</span>
                {days.map(day => <div role="cell" key={day.date}>
                  {routineEvents.filter(item => item.status === "scheduled" && item.scheduledDate === day.date && item.startMinute === null).map(item =>
                    <button key={item.id} type="button" className="routine-agenda__event" draggable={false} aria-haspopup="dialog" onClick={() => setEditingAgenda({ item })}>
                      <strong>{item.title}</strong><span>{t("时间待定")}{item.durationMinutes != null ? ` · ${item.durationMinutes / 60} h` : ""}</span>
                    </button>)}
                </div>)}
              </div>}
            <div role="row" className="weekly-reference-body" style={{ height: 1440 * PIXELS_PER_MINUTE }}>
              <div role="rowheader" className="weekly-reference-hours">{HOURS.map(minute => <span key={minute} style={{ top: minute * PIXELS_PER_MINUTE }}>{referenceClock(minute)}</span>)}</div>
              {days.map(day => <div role="cell" aria-label={day.date} key={day.date} data-reference-date={day.date} className={`weekly-reference-day${day.date === today ? " is-today" : ""}`}>
                {day.periods.map(period => {
                  const name = displayTitle(period);
                  const time = periodTime(period);
                  return <button type="button" key={`${period.kind}:${period.id}`} draggable={false} aria-haspopup="dialog"
                    className={`weekly-reference-period is-${period.kind}${period.end - period.start < 75 ? " is-short" : ""}`}
                    onClick={() => setDetail({ date: day.date, period })}
                    style={{
                      top: period.start * PIXELS_PER_MINUTE,
                      height: Math.min((1440 - period.start) * PIXELS_PER_MINUTE, Math.max(period.endUnknown ? 15 : 1, (period.end - period.start) * PIXELS_PER_MINUTE)),
                      left: `calc(${period.lane / period.lanes * 100}% + 3px)`, width: `calc(${100 / period.lanes}% - 6px)`
                    }}
                    title={`${t(KIND_LABEL[period.kind])} · ${name} · ${time}`}>
                    <strong>{name}</strong><time>{time}</time>
                  </button>;
                })}
              </div>)}
            </div>
          </div>
        </div>
        {detail && <dialog ref={detailRef} className="weekly-reference-detail" aria-labelledby="weekly-reference-detail-title"
          onCancel={event => { if (cancelling) event.preventDefault(); }} onClose={() => { setDetail(null); setAgendaError(""); }}>
          <h3 id="weekly-reference-detail-title">{t("详情")}</h3>
          <p><time dateTime={detail.date}>{detail.date}</time></p>
          <p className="weekly-reference-detail-kind">{t(KIND_LABEL[detail.period.kind])}</p>
          <p className="weekly-reference-detail-name">{displayTitle(detail.period)}</p>
          <p><time>{periodTime(detail.period)}</time></p>
          {agendaError && <p className="weekly-reference-warning" role="alert">{t(agendaError)}</p>}
          <div className="weekly-reference-template-actions">
            {detail.period.kind === "template" && !editingTemplate && <button className="plan-button" type="button" onClick={() => { closeDetail(); openTemplate(detail.period.id); }}>{t("编辑")}</button>}
            {detailAgenda && <>
              <button className="plan-button" type="button" disabled={cancelling} onClick={() => { closeDetail(); setEditingAgenda({ item: detailAgenda }); }}>{t("调整时间与时长")}</button>
              <button className="plan-button" type="button" disabled={cancelling} onClick={() => void cancelAgenda(detailAgenda)}>{t("取消临时日程")}</button>
            </>}
            <button className="plan-button" type="button" disabled={cancelling} onClick={closeDetail}>{t("关闭")}</button>
          </div>
        </dialog>}
        <div className="weekly-reference-notes">
          {legacyDays?.some(day => day.earlyStart) && <p>{t("早课日已按准备时长提前起床，并向前保护至少9小时睡眠与入睡缓冲。")}</p>}
          {days.some(day => day.overlaps) && <p className="weekly-reference-warning">{t("有时间冲突，重叠时段已并排显示。")}</p>}
          {legacyDays?.filter(day => day.unavailable.length > 0).map(day => <p key={day.date}>{day.date} {t("请另择时间")} · {day.unavailable.map(title => t(title)).join(locale === "en" ? ", " : "、")}</p>)}
          <p>{t("空白不代表可用容量。")}</p>
        </div>
      </div>
      <WeeklyReferenceAgendaDock startDate={weekStart} endDate={weekEnd} selectedDate={anchor}
        onEventsChange={setRoutineEvents} onEdit={item => setEditingAgenda({ item })} />
    </div>
    {editingAgenda && <AgendaEventEditor item={editingAgenda.item} date={anchor} onClose={() => setEditingAgenda(null)}
      onSaved={() => setMessage(editingAgenda.item?.status === "scheduled" ? "临时日程已更新。" : "临时事项已加入对应日期。")} />}
  </section>;
}
