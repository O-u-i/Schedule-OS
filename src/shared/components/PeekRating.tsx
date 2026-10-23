import { useRef, useState, type KeyboardEvent } from "react";
import "./peek-rating.css";

export function PeekRating({ value, onChange, ariaLabel, readOnly = false }: { value: number; onChange?: (value: number) => void; ariaLabel: string; readOnly?: boolean }) {
  const score = Math.max(0, Math.min(5, Math.round(value || 0)));
  const [preview, setPreview] = useState(0);
  const buttons = useRef<Array<HTMLButtonElement | null>>([]);
  const commit = (next: number) => onChange?.(next === score ? 0 : next);
  const keyDown = (event: KeyboardEvent<HTMLButtonElement>, item: number) => {
    if (readOnly) return;
    let next: number | null = null;
    if (["ArrowRight", "ArrowUp"].includes(event.key)) next = Math.min(5, score + 1);
    if (["ArrowLeft", "ArrowDown"].includes(event.key)) next = Math.max(0, score - 1);
    if (event.key === "Home") next = 0;
    if (event.key === "End") next = 5;
    if (event.key === "Delete" || event.key === "Backspace") next = 0;
    if (event.key === " " || event.key === "Enter") next = item === score ? 0 : item;
    if (next === null) return;
    event.preventDefault();
    onChange?.(next);
    buttons.current[Math.max(1, next) - 1]?.focus();
  };
  const shown = preview || score;
  return <div className={`peek-rating${readOnly ? " is-readonly" : ""}`} role={readOnly ? "img" : "radiogroup"} aria-label={readOnly ? `${ariaLabel}: ${score}/5` : ariaLabel} onMouseLeave={() => setPreview(0)}>
    {[1, 2, 3, 4, 5].map((item) => <button key={item} ref={(element) => { buttons.current[item - 1] = element; }} type="button" className={`peek-rating__star${item <= shown ? " is-lit" : ""}`} role={readOnly ? undefined : "radio"} aria-checked={readOnly ? undefined : item === score} aria-label={`${item}/5`} tabIndex={readOnly ? -1 : item === (score || 1) ? 0 : -1} disabled={readOnly} onMouseEnter={() => setPreview(item)} onClick={() => commit(item)} onKeyDown={(event) => keyDown(event, item)}>
      <span aria-hidden="true">★</span>
    </button>)}
  </div>;
}
