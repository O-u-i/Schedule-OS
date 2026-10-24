import { Children, isValidElement, useEffect, useLayoutEffect, useId, useRef, useState, type ChangeEvent, type CSSProperties, type ReactNode } from "react";
import "./glide-select.css";

export interface GlideOption { value: string; label: string; disabled?: boolean; }
type OptionElementProps = { value?: string; disabled?: boolean; children?: ReactNode };

export function GlideSelect({ options: suppliedOptions, children, value, defaultValue, onChange, ariaLabel, id, name, required, disabled, className = "", ...ariaProps }: {
  options?: GlideOption[];
  children?: ReactNode;
  value?: string | number;
  defaultValue?: string | number;
  onChange?: (event: ChangeEvent<HTMLSelectElement>) => void;
  ariaLabel?: string;
  "aria-label"?: string;
  id?: string;
  name?: string;
  required?: boolean;
  disabled?: boolean;
  className?: string;
}) {
  const accessibleName = ariaLabel ?? ariaProps["aria-label"];
  const childOptions = Children.toArray(children).flatMap((child) => {
    if (!isValidElement<OptionElementProps>(child) || child.type !== "option") return [];
    const label = Children.toArray(child.props.children).map((part) => typeof part === "string" || typeof part === "number" ? String(part) : "").join("");
    return [{ value: String(child.props.value ?? ""), label, disabled: Boolean(child.props.disabled) }];
  });
  const options = suppliedOptions ?? childOptions;
  const [uncontrolledValue, setUncontrolledValue] = useState(String(defaultValue ?? options[0]?.value ?? ""));
  const selectedValue = value === undefined ? uncontrolledValue : String(value);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [side, setSide] = useState<"top" | "bottom">("bottom");
  const [menuPosition, setMenuPosition] = useState<CSSProperties>({ position: "fixed" });
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const native = useRef<HTMLSelectElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const scrubbing = useRef<number | null>(null);
  const listId = useId();
  const selected = options.findIndex((item) => item.value === selectedValue && !item.disabled);
  const current = selected >= 0 ? selected : options.findIndex((item) => !item.disabled);

  useEffect(() => {
    if (!open) return;
    const close = (event: PointerEvent) => {
      if (root.current && !root.current.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", close, true);
    return () => document.removeEventListener("pointerdown", close, true);
  }, [open]);

  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      const rect = root.current?.getBoundingClientRect();
      if (!rect) return;
      const menuHeight = list.current?.offsetHeight ?? 0;
      const above = rect.bottom + menuHeight + 6 > window.innerHeight && rect.top > window.innerHeight - rect.bottom;
      setSide(above ? "top" : "bottom");
      setMenuPosition({ position: "fixed", left: Math.max(8, Math.min(rect.left, window.innerWidth - Math.max(rect.width, 126) - 8)), top: above ? Math.max(8, rect.top - menuHeight - 6) : rect.bottom + 6, bottom: "auto", width: Math.max(rect.width, 126), maxHeight: Math.max(32, (above ? rect.top : window.innerHeight - rect.bottom) - 14) });
    };
    place();
    const scroll = (event: Event) => { if (!list.current?.contains(event.target as Node)) place(); };
    window.addEventListener("resize", place);
    window.addEventListener("scroll", scroll, true);
    return () => { window.removeEventListener("resize", place); window.removeEventListener("scroll", scroll, true); };
  }, [open, options.length]);

  const nextEnabled = (from: number, direction: 1 | -1) => {
    if (!options.length) return -1;
    for (let index = Math.max(0, Math.min(options.length - 1, from)); index >= 0 && index < options.length; index += direction) {
      if (!options[index].disabled) return index;
    }
    return options.findIndex((item) => !item.disabled);
  };
  const choose = (index: number) => {
    const option = options[index];
    if (!option || option.disabled || disabled) return;
    if (value === undefined) setUncontrolledValue(option.value);
    const control = native.current;
    setOpen(false);
    trigger.current?.focus({ preventScroll: true });
    if (control) {
      control.value = option.value;
      onChange?.({ target: control, currentTarget: control } as ChangeEvent<HTMLSelectElement>);
    }
  };
  const openMenu = (index: number) => {
    if (disabled || !options.some((item) => !item.disabled)) return;
    setActive(nextEnabled(index, 1));
    setOpen(true);
  };
  const indexAt = (clientY: number) => {
    const items = Array.from(list.current?.querySelectorAll<HTMLElement>("[role=option]") ?? []);
    return items.findIndex((item, index) => { const rect = item.getBoundingClientRect(); return clientY >= rect.top && clientY < rect.bottom && !options[index].disabled; });
  };
  const keyDown = (event: React.KeyboardEvent<HTMLButtonElement>) => {
    if (!open) {
      if (["Enter", " ", "ArrowDown", "ArrowUp"].includes(event.key)) {
        event.preventDefault();
        openMenu(event.key === "ArrowUp" ? options.length - 1 : current);
      }
      return;
    }
    const position = active < 0 ? current : active;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      setActive(nextEnabled(position + (event.key === "ArrowDown" ? 1 : -1), event.key === "ArrowDown" ? 1 : -1));
    } else if (event.key === "Home" || event.key === "End") {
      event.preventDefault();
      setActive(nextEnabled(event.key === "Home" ? 0 : options.length - 1, event.key === "Home" ? 1 : -1));
    } else if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      choose(position);
    } else if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
    } else if (event.key === "Tab") {
      setOpen(false);
    } else if (event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
      const needle = event.key.toLocaleLowerCase();
      const match = options.findIndex((option, offset) => !option.disabled && offset > position && option.label.toLocaleLowerCase().startsWith(needle));
      const wrapped = match < 0 ? options.findIndex((option) => !option.disabled && option.label.toLocaleLowerCase().startsWith(needle)) : match;
      if (wrapped >= 0) setActive(wrapped);
    }
  };

  return <div ref={root} className={`glide-select ${className}`} data-open={open ? "true" : "false"}>
    <button ref={trigger} id={id} type="button" role="combobox" className="glide-select__trigger" aria-haspopup="listbox" aria-expanded={open} aria-controls={listId} aria-activedescendant={open && active >= 0 ? `${listId}-${active}` : undefined} aria-label={accessibleName} aria-required={required || undefined} disabled={disabled} onKeyDown={keyDown} onClick={() => open ? setOpen(false) : openMenu(current)}>
      <span className="glide-select__label">{options[current]?.label}</span><span className="glide-select__chevron" aria-hidden="true">⌄</span>
    </button>
    <select ref={native} name={name} required={required} disabled={disabled} tabIndex={-1} aria-hidden="true" className="glide-select__native" value={selectedValue} onChange={() => {}} onInvalid={(event) => { event.preventDefault(); trigger.current?.focus(); openMenu(current); }}>
      {options.map((item) => <option key={item.value} value={item.value} disabled={item.disabled}>{item.label}</option>)}
    </select>
    {open && <div ref={list} id={listId} className="glide-select__menu" role="listbox" aria-label={accessibleName} data-side={side} style={menuPosition}
      onPointerMove={(event) => { if (event.pointerType === "mouse" && scrubbing.current === null) setActive(indexAt(event.clientY)); }}
      onPointerLeave={() => { if (scrubbing.current === null) setActive(-1); }}
      onPointerDown={(event) => { if (event.button !== 0) return; try { event.currentTarget.setPointerCapture(event.pointerId); } catch { /* pointer capture is optional */ } scrubbing.current = event.pointerId; setActive(indexAt(event.clientY)); }}
      onPointerMoveCapture={(event) => { if (scrubbing.current === event.pointerId) setActive(indexAt(event.clientY)); }}
      onPointerUp={(event) => { if (scrubbing.current !== event.pointerId) return; const index = indexAt(event.clientY); scrubbing.current = null; if (index >= 0) choose(index); }}
      onPointerCancel={() => { scrubbing.current = null; }}>
      <span className="glide-select__pill" aria-hidden="true" style={{ transform: `translateY(${Math.max(0, active) * 31}px)`, opacity: active < 0 ? 0 : 1 }} />
      {options.map((item, index) => <button type="button" id={`${listId}-${index}`} role="option" tabIndex={-1} aria-selected={item.value === selectedValue} aria-disabled={item.disabled || undefined} disabled={item.disabled} data-index={index} className={`glide-select__option${item.value === selectedValue ? " is-selected" : ""}${index === active ? " is-active" : ""}${item.disabled ? " is-disabled" : ""}`} key={item.value} onClick={() => choose(index)}>
        <span className="glide-select__name">{item.label}</span><span className="glide-select__check" aria-hidden="true">{item.value === selectedValue ? "✓" : ""}</span>
      </button>)}
    </div>}
  </div>;
}
