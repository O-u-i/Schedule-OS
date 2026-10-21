import { useEffect, useRef, useState, type CSSProperties, type FormEvent } from "react";
import { addDays, parseLocalDate, toLocalDateKey, todayKey } from "../../shared/dates";
import { useI18n } from "../../shared/i18n";
import { buildReferenceWeek, referenceClock, type ReferencePeriod, type ReferenceTemplate } from "./weeklyReferenceDomain";
import { weeklyReferenceService } from "./weeklyReferenceService";
import type { PlanSnapshot } from "./types";
import "./weekly-reference.css";

const FIELDS: { key: keyof ReferenceTemplate; label: string }[] = [{ key: "wake", label: "起床参考时间" }, { key: "bedtime", label: "休息参考时间" }, { key: "lunch", label: "午餐参考时间" }, { key: "dinner", label: "晚餐参考时间" }, { key: "walk", label: "散步参考时间" }];
export function WeeklyReference({ snapshot, today = todayKey() }: { snapshot: Pick<PlanSnapshot, "constraints">; today?: string }) {
  const { t, locale } = useI18n();
  const [anchor, setAnchor] = useState(today);
  const [saved, setSaved] = useState(() => weeklyReferenceService.read());
  const [draft, setDraft] = useState(saved.template);
  const [editing, setEditing] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [detail, setDetail] = useState<{ date: string; period: ReferencePeriod } | null>(null);
  const detailRef = useRef<HTMLDialogElement>(null);
  useEffect(() => { if (detail && !detailRef.current?.open) detailRef.current?.showModal(); }, [detail]);
  const days = buildReferenceWeek(snapshot.constraints, anchor, saved.template);
  const firstMinute = Math.min(360, ...days.flatMap(day => day.periods.map(item => Math.floor(item.start / 60) * 60)));
  const hours = Array.from({ length: (1440 - firstMinute) / 60 + 1 }, (_, index) => firstMinute + index * 60);
  const gridHeight = (1440 - firstMinute) * .8;
  const save = (event: FormEvent) => {
    event.preventDefault(); setError("");
    try { weeklyReferenceService.save(draft); setSaved({ template: { ...draft }, warning: "" }); setEditing(false); setMessage("参考模板已保存到本机，未创建打卡任务。"); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "参考模板未能保存；请保留当前页面后重试。"); }
  };
  return <section className="weekly-reference" aria-labelledby="weekly-reference-title">
    <header className="weekly-reference-header"><div><h2 id="weekly-reference-title">{t("每周作息参考")}</h2><p>{t("只作参考，不是打卡清单。具体任务由你在“日历与打卡”中手动添加。")}</p></div><button className="plan-button" aria-expanded={editing} onClick={() => { setDraft(saved.template); setEditing(!editing); setMessage(""); setError(""); }}>{t("调整参考模板")}</button></header>
    {saved.warning && <p className="weekly-reference-warning" role="status">{t(saved.warning)}</p>}
    {message && <p className="weekly-reference-message" role="status">{t(message)}</p>}
    {error && <p className="weekly-reference-warning" role="alert">{t(error)}</p>}
    {editing && <form className="weekly-reference-editor" onSubmit={save}><p>{t("这些时间只调整作息示例，不修改课表、主本、周承诺或打卡。")}</p><div>{FIELDS.map(field => <label key={field.key}>{t(field.label)}<input required type="time" value={referenceClock(draft[field.key])} onChange={event => { const [hour, minute] = event.target.value.split(":").map(Number); setDraft({ ...draft, [field.key]: hour * 60 + minute }); }} /></label>)}</div><p>{t("遇早课时，起床示例先提前至课前一小时，前夜休息同步提前；这不包含通勤，请按真实路程再调整。")}</p><div className="weekly-reference-editor-actions"><button className="plan-button plan-button--primary" type="submit">{t("保存参考模板")}</button><button className="plan-button" type="button" onClick={() => { setEditing(false); setError(""); }}>{t("取消")}</button></div></form>}
    <div className="weekly-reference-toolbar"><div><button className="plan-button" onClick={() => setAnchor(toLocalDateKey(addDays(parseLocalDate(anchor), -7)))}>{t("上一周")}</button><button className="plan-button" onClick={() => setAnchor(today)}>{t("本周")}</button><button className="plan-button" onClick={() => setAnchor(toLocalDateKey(addDays(parseLocalDate(anchor), 7)))}>{t("下一周")}</button></div><strong>{days[0].date} — {days[6].date}</strong><div className="weekly-reference-legend"><span className="is-fixed">{t("已登记课表 / 固定时段")}</span><span className="is-suggestion">{t("可调整作息示例")}</span></div></div>
    <div className="weekly-reference-scroll" tabIndex={0} aria-label={t("七天作息参考表，可横向滚动")}><div role="table" aria-label={t("七天作息参考表")} className="weekly-reference-table">
      <div role="row" className="weekly-reference-head"><div role="columnheader">{t("时间")}</div>{days.map(day => <div role="columnheader" key={day.date} className={day.date === today ? "is-today" : ""}><strong>{new Intl.DateTimeFormat(locale, { weekday: "short" }).format(parseLocalDate(day.date))}</strong><time dateTime={day.date}>{day.date.slice(5).replace("-", "/")}</time></div>)}</div>
      <div role="row" className="weekly-reference-body" style={{ height: gridHeight }}><div role="rowheader" className="weekly-reference-hours">{hours.map(minute => <span key={minute} style={{ top: (minute - firstMinute) * .8 }}>{referenceClock(minute)}</span>)}</div>{days.map(day => <div role="cell" aria-label={day.date} key={day.date} className={`weekly-reference-day${day.date === today ? " is-today" : ""}`}>{day.periods.map(period => <button type="button" className={`weekly-reference-period is-${period.kind}${period.end - period.start < 75 ? " is-short" : ""}`} key={period.id} aria-haspopup="dialog" onClick={() => setDetail({ date: day.date, period })} style={{ top: Math.min((period.start - firstMinute) * .8, gridHeight - 44), height: Math.max(44, (period.end - period.start) * .8), left: `calc(${period.lane / period.lanes * 100}% + 3px)`, width: `calc(${100 / period.lanes}% - 6px)` } as CSSProperties} title={`${period.kind === "fixed" ? t("已登记课表 / 固定时段") : t("可调整作息示例")} · ${period.kind === "fixed" ? period.title : t(period.title)} · ${referenceClock(period.start)}–${referenceClock(period.end)}`}><strong>{period.kind === "fixed" ? period.title : t(period.title)}</strong><time><span>{referenceClock(period.start)}</span>–<wbr /><span>{referenceClock(period.end)}</span></time></button>)}</div>)}</div>
    </div></div>
    {detail && <dialog ref={detailRef} className="weekly-reference-detail" aria-labelledby="weekly-reference-detail-title" onClose={() => setDetail(null)}><h3 id="weekly-reference-detail-title">{t("详情")}</h3><p><time dateTime={detail.date}>{detail.date}</time></p><p className="weekly-reference-detail-kind">{detail.period.kind === "fixed" ? t("已登记课表 / 固定时段") : t("可调整作息示例")}</p><p className="weekly-reference-detail-name">{detail.period.kind === "fixed" ? detail.period.title : t(detail.period.title)}</p><p><time>{referenceClock(detail.period.start)}–{referenceClock(detail.period.end)}</time></p><button className="plan-button" type="button" onClick={() => detailRef.current?.close()}>{t("关闭")}</button></dialog>}
    <div className="weekly-reference-notes">{days.some(day => day.earlyStart) && <p>{t("早课日已提前起床示例；请另留通勤和课前准备，前夜休息也相应提前。")}</p>}{days.some(day => day.overlaps) && <p className="weekly-reference-warning">{t("有固定时段重叠，已并排保留，请核对原课表。")}</p>}{days.filter(day => day.unavailable.length > 0).map(day => <p key={day.date}>{day.date}: {t("请另择时间")} — {day.unavailable.map(title => t(title)).join(locale === "en" ? ", " : "、")}</p>)}<p>{t("作息为可调整示例，空白不代表可用容量。课表按当前登记及有效日期显示；不会生成周期安排或打卡。")}</p></div>
  </section>;
}
