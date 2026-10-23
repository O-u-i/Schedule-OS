import "./spring-check.css";

export function SpringCheck({ checked, onChange, label, disabled = false, readOnly = false }: { checked: boolean; onChange?: (value: boolean) => void; label: string; disabled?: boolean; readOnly?: boolean }) {
  return <button type="button" className={`spring-check${checked ? " is-checked" : ""}`} role="checkbox" aria-checked={checked} aria-label={label} disabled={disabled || readOnly} onClick={() => onChange?.(!checked)}>
    <span className="spring-check__box" aria-hidden="true">{checked ? "✓" : ""}</span><span className="spring-check__label">{label}</span>
  </button>;
}
