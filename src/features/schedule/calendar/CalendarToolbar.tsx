import { useEffect, useId, useMemo, useState } from "react";
import { useI18n } from "../../../shared/i18n";
import { GlideSelect } from "../../../shared/components/GlideSelect";

interface Props {
  anchor: Date;
  minYear: number;
  maxYear: number;
  canPrevious: boolean;
  canNext: boolean;
  onSelectMonth: (year: number, month: number) => boolean;
  onPrevious: () => void;
  onNext: () => void;
  onToday: () => void;
}
export function CalendarToolbar({ anchor, minYear, maxYear, canPrevious, canNext, onSelectMonth, onPrevious, onNext, onToday }: Props) {
  const { t, locale } = useI18n();
  const id = useId();
  const [yearInput, setYearInput] = useState(String(anchor.getFullYear()));
  const [invalid, setInvalid] = useState(false);
  const year = anchor.getFullYear();
  const month = anchor.getMonth() + 1;
  useEffect(() => { setYearInput(String(year)); setInvalid(false); }, [year, month]);
  const commit = (nextMonth = month) => {
    const nextYear = Number(yearInput);
    if (!/^\d{4}$/.test(yearInput) || !Number.isInteger(nextYear) || nextYear < minYear || nextYear > maxYear) { setInvalid(true); return; }
    setInvalid(!onSelectMonth(nextYear, nextMonth));
  };
  const caption = useMemo(
    () => new Intl.DateTimeFormat(locale, { year: "numeric", month: "long" }).format(anchor),
    [locale, anchor]
  );
  const months = useMemo(() => {
    const format = new Intl.DateTimeFormat(locale, { month: "long" });
    return Array.from({ length: 12 }, (_, index) => ({
      value: String(index + 1), label: format.format(new Date(2026, index, 1))
    }));
  }, [locale]);
  return (
    <div className="calendar-navigation">
      <div className="calendar-navigation__main">
        <h2 aria-live="polite">{caption}</h2>
        <div className="calendar-navigation__arrows" role="group" aria-label={t("切换月份")}>
          <button className="calendar-icon-button" aria-label={t("上个月")} disabled={!canPrevious} onClick={onPrevious}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m14 6-6 6 6 6" /></svg></button>
          <button className="button button--ghost calendar-today" onClick={() => { setYearInput(String(new Date().getFullYear())); setInvalid(false); onToday(); }}>{t("今天")}</button>
          <button className="calendar-icon-button" aria-label={t("下个月")} disabled={!canNext} onClick={onNext}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m10 6 6 6-6 6" /></svg></button>
        </div>
      </div>
      <div className="calendar-navigation__jump" role="group" aria-label={t("直接选择年月")}>
        <label htmlFor={`${id}-year`}>{t("年份")}</label>
        <input id={`${id}-year`} type="number" inputMode="numeric" min={minYear} max={maxYear} step={1} value={yearInput} aria-invalid={invalid} aria-describedby={`${id}-hint${invalid ? ` ${id}-error` : ""}`} onChange={(event) => { setYearInput(event.target.value); setInvalid(false); }} onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); commit(); } else if (event.key === "Escape") { setYearInput(String(year)); setInvalid(false); } }} />
        <label htmlFor={`${id}-month`}>{t("月份")}</label>
        <GlideSelect id={`${id}-month`} ariaLabel={t("月份")} options={months} value={String(month)} onChange={(event) => commit(Number(event.target.value))} />
        <button type="button" className="button button--primary calendar-jump" onClick={() => commit()}>{t("前往")}</button>
      </div>
      <span id={`${id}-hint`} className="calendar-navigation__hint">{t("年份范围：{min}–{max}", { min: minYear, max: maxYear })}</span>
      {invalid && <p id={`${id}-error`} className="calendar-navigation__error" role="alert">{t("请输入 {min}–{max} 之间的完整年份。", { min: minYear, max: maxYear })}</p>}
    </div>
  );
}
