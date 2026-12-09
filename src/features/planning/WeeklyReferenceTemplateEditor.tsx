import { useState, type FormEvent } from "react";
import { isReferenceBlock, referenceClock, type ReferenceBlock } from "./weeklyReferenceDomain";

type DraftBlock = Omit<ReferenceBlock, "start" | "end"> & { start: string; end: string };

function timeMinutes(time: string): number {
  if (time === "24:00") return 1440;
  if (!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time)) return NaN;
  const [hour, minute] = time.split(":").map(Number);
  return hour * 60 + minute;
}

export function WeeklyReferenceTemplateEditor({ blocks, initialBlockId, weekdays, t, onSave, onClose }: {
  blocks: ReferenceBlock[];
  initialBlockId: string | null;
  weekdays: string[];
  t: (source: string, params?: Record<string, string>) => string;
  onSave: (blocks: ReferenceBlock[]) => Promise<void>;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState<DraftBlock[]>(() => blocks.map(block => ({
    ...block, start: referenceClock(block.start), end: referenceClock(block.end)
  })));
  const [activeId, setActiveId] = useState(initialBlockId);
  const [error, setError] = useState<{ message: string; blockId?: string } | null>(null);
  const [saving, setSaving] = useState(false);

  const update = (id: string, change: Partial<DraftBlock>) => {
    setDraft(current => current.map(block => block.id === id ? { ...block, ...change } : block));
    setError(null);
  };
  const add = () => {
    const id = crypto.randomUUID();
    setDraft(current => [...current, { id, title: "", days: [], start: "", end: "", parked: false }]);
    setActiveId(id);
    setError(null);
  };
  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (saving) return;
    const next = draft.map(block => ({
      ...block, title: block.title.trim(), days: [...block.days].sort((a, b) => a - b),
      start: timeMinutes(block.start), end: timeMinutes(block.end)
    }));
    const invalid = next.find((block): boolean => !isReferenceBlock(block));
    if (invalid) {
      setActiveId(invalid.id);
      const message = !invalid.title ? "请输入参考时段名称。" :
        !invalid.parked && !invalid.days.length ? "请至少选择一个星期。" :
        Number.isNaN(invalid.start) ? "请输入有效的开始时间。" : "结束时间须晚于开始时间；跨午夜请拆为两条。";
      setError({ message, blockId: invalid.id });
      return;
    }
    setSaving(true);
    try { await onSave(next); }
    catch (cause) { setError({ message: cause instanceof Error ? cause.message : "参考模板未能保存；请保留当前页面后重试。" }); }
    finally { setSaving(false); }
  };

  return <form className="weekly-reference-editor" aria-label={t("调整参考模板")} onSubmit={save} noValidate>
    <p>{t("模板不会更改固定时段、临时日程或打卡。")}</p>
    {draft.length === 0 && <p>{t("暂无参考时段")}</p>}
    <ul className="weekly-reference-template-list">
      {draft.map(block => {
        const title = block.title || t("新参考时段");
        return <li key={block.id} className="weekly-reference-template-item">
          <div className="weekly-reference-template-summary">
            <div>
              <strong>{title}</strong>
              <div className="weekly-reference-template-meta">
                {block.parked && <span>{t("已停放")}</span>}
                {block.days.length > 0 && <span>{[...block.days].sort((a, b) => a - b).map(day => weekdays[day - 1]).join(" · ")}</span>}
                {block.start && block.end && <span>{block.start}–{block.end}</span>}
              </div>
            </div>
            <div className="weekly-reference-template-actions">
              <button type="button" className="plan-button" aria-expanded={activeId === block.id} aria-label={t("编辑 {name}", { name: title })} onClick={() => setActiveId(activeId === block.id ? null : block.id)}>{t("编辑")}</button>
              <button type="button" className="plan-button" onClick={() => update(block.id, { parked: !block.parked })}>{t(block.parked ? "恢复参考时段" : "停放参考时段")}</button>
              <button type="button" className="plan-button" aria-label={t("删除 {name}", { name: title })} onClick={() => { setDraft(current => current.filter(item => item.id !== block.id)); setError(null); }}>{t("删除")}</button>
            </div>
          </div>
          {activeId === block.id && <div className="weekly-reference-template-fields">
            <label>{t("名称")}<input autoFocus required value={block.title} maxLength={500} onChange={event => update(block.id, { title: event.target.value })} /></label>
            <div className="weekly-reference-template-times">
              <label>{t("开始时间")}<input required type="time" value={block.start} onChange={event => update(block.id, { start: event.target.value })} /></label>
              <label>{t("结束时间")}<input required type="time" disabled={block.end === "24:00"} value={block.end === "24:00" ? "" : block.end} onChange={event => update(block.id, { end: event.target.value })} /></label>
              <label className="weekly-reference-template-check"><input type="checkbox" checked={block.end === "24:00"} onChange={event => update(block.id, { end: event.target.checked ? "24:00" : "" })} />{t("结束于当天午夜（24:00）")}</label>
            </div>
            <fieldset className="weekly-reference-template-days"><legend>{t("星期")}</legend>
              {weekdays.map((weekday, index) => {
                const day = index + 1;
                return <label key={day} className="weekly-reference-template-check"><input type="checkbox" checked={block.days.includes(day)} onChange={event => update(block.id, { days: event.target.checked ? [...block.days, day] : block.days.filter(value => value !== day) })} />{weekday}</label>;
              })}
            </fieldset>
            {error?.blockId === block.id && <p className="weekly-reference-warning" role="alert">{t(error.message)}</p>}
          </div>}
        </li>;
      })}
    </ul>
    {error && !error.blockId && <p className="weekly-reference-warning" role="alert">{t(error.message)}</p>}
    <div className="weekly-reference-template-actions">
      <button className="plan-button" type="button" onClick={add}>{t("添加参考时段")}</button>
      <button className="plan-button plan-button--primary" type="submit" disabled={saving}>{t("保存参考模板")}</button>
      <button className="plan-button" type="button" disabled={saving} onClick={onClose}>{t("取消")}</button>
    </div>
  </form>;
}
