import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from "react";
import { useI18n } from "../../shared/i18n";
import type { PlanNode } from "./types";
import { comparePlanNodes, referenceTitle, type DateWindow } from "./viewDomain";
import { ReferenceStatusControl, type ReferenceStatus } from "./ReferenceStatusControl";
import { PlanDialog } from "./PlanEditor";
import { toErrorMessage } from "../../shared/errors";
import { parseLocalDate } from "../../shared/dates";
import { scheduleDateAtPoint } from "../schedule/useProjectPointerDrag";
import "./plan-timeline.css";

type Stop = { date: string; nodes: PlanNode[] };

function routeStops(nodes: PlanNode[], window: DateWindow) {
  const stops = new Map<string, PlanNode[]>([[window.start, []], [window.end, []]]);
  const add = (date: string | null, node: PlanNode) => {
    if (!date || date < window.start || date > window.end) return;
    const existing = stops.get(date) ?? [];
    if (!existing.some(item => item.id === node.id)) existing.push(node);
    stops.set(date, existing);
  };
  for (const node of nodes.filter(item => item.node_type !== "container").slice().sort(comparePlanNodes)) {
    add(node.reference_date ?? node.planned_start ?? node.scheduled_date ?? node.deadline ?? node.planned_end, node);
  }
  return Array.from(stops, ([date, stopNodes]): Stop => ({ date, nodes: stopNodes.sort(comparePlanNodes) })).sort((a, b) => a.date.localeCompare(b.date));
}

interface Props {
  nodes: PlanNode[]; window: DateWindow;
  statusFor?: (node: PlanNode) => ReferenceStatus;
  onStatusChange?: (node: PlanNode, value: ReferenceStatus) => void;
  onDateChange?: (node: PlanNode, date: string) => Promise<void>;
  pathFor?: (node: PlanNode) => string;
  busy?: boolean;
}

export function PlanTimeline({ nodes, window, statusFor = () => "unseen", onStatusChange, onDateChange, pathFor = node => node.title, busy = false }: Props) {
  const { t } = useI18n();
  const frame = useRef<HTMLDivElement>(null);
  const [columns, setColumns] = useState(4);
  const [line, setLine] = useState({ path: "", width: 1, height: 1 });
  const [editing, setEditing] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [dragging, setDragging] = useState({ id: "", date: "" });
  const dragCleanup = useRef(() => {});
  useEffect(() => () => dragCleanup.current(), []);
  const edited = nodes.find(node => node.id === editing);
  const stops = useMemo(() => routeStops(nodes, window), [nodes, window]);
  const rows = Array.from({ length: Math.ceil(stops.length / columns) }, (_, i) => stops.slice(i * columns, (i + 1) * columns));
  useLayoutEffect(() => {
    const element = frame.current;
    if (!element) return;
    const measure = () => {
      const rect = element.getBoundingClientRect();
      if (!rect.width) return;
      const next = Math.min(stops.length, Math.max(1, Math.floor((rect.width - 32) / 228)));
      if (next !== columns) { setColumns(next); return; }
      const dots = Array.from(element.querySelectorAll<HTMLElement>(".plan-route-dot"), item => { const r = item.getBoundingClientRect(); return { x: r.left + r.width / 2 - rect.left, y: r.top + r.height / 2 - rect.top }; });
      let path = dots.length ? "M " + dots[0].x + " " + dots[0].y : "";
      for (let i = 1; i < dots.length; i++) {
        const before = dots[i - 1], after = dots[i];
        if (Math.abs(before.y - after.y) < 1) path += " L " + after.x + " " + after.y;
        else {
          const direction = Math.floor((i - 1) / columns) % 2 === 0 ? 1 : -1;
          const edge = direction === 1 ? rect.width - 8 : 8;
          const radius = Math.min(16, (after.y - before.y) / 2);
          path += " L " + (edge - direction * radius) + " " + before.y + " Q " + edge + " " + before.y + " " + edge + " " + (before.y + radius) + " L " + edge + " " + (after.y - radius) + " Q " + edge + " " + after.y + " " + (edge - direction * radius) + " " + after.y + " L " + after.x + " " + after.y;
        }
      }
      setLine(previous => previous.path === path && previous.width === rect.width && previous.height === rect.height ? previous : { path, width: rect.width, height: rect.height });
    };
    measure();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    observer?.observe(element);
    globalThis.window.addEventListener("resize", measure);
    return () => { observer?.disconnect(); globalThis.window.removeEventListener("resize", measure); };
  }, [columns, stops]);
  const moveDate = async (node: PlanNode, date: string) => {
    if (!onDateChange || !date || saving || busy) return;
    setError("");
    try { parseLocalDate(date); setSaving(true); await onDateChange(node, date); setEditing(null); }
    catch (cause) { setError(toErrorMessage(cause)); }
    finally { setSaving(false); }
  };
  const open = (node: PlanNode) => { if (!busy && !saving) { setError(""); setEditing(node.id); } };
  const startDrag = (node: PlanNode, event: ReactPointerEvent<HTMLElement>) => {
    if (!onDateChange || busy || saving || event.button !== 0 || (event.target as HTMLElement).closest(".plan-path-hint")) return;
    dragCleanup.current();
    const { pointerId, clientX, clientY } = event;
    let active = false;
    const dropDate = (x: number, y: number) => {
      const hit = document.elementFromPoint(x, y);
      return hit && frame.current?.contains(hit) ? scheduleDateAtPoint(x, y) : "";
    };
    const cleanup = () => {
      globalThis.window.removeEventListener("pointermove", move);
      globalThis.window.removeEventListener("pointerup", finish);
      globalThis.window.removeEventListener("pointercancel", cancel);
      globalThis.window.removeEventListener("keydown", escape);
      dragCleanup.current = () => {};
    };
    const move = (next: PointerEvent) => {
      if (next.pointerId !== pointerId || !active && Math.hypot(next.clientX - clientX, next.clientY - clientY) < 5) return;
      active = true; next.preventDefault();
      setDragging({ id: node.id, date: dropDate(next.clientX, next.clientY) });
    };
    const finish = (next: PointerEvent) => {
      if (next.pointerId !== pointerId) return;
      const date = active ? dropDate(next.clientX, next.clientY) : "";
      cleanup(); setDragging({ id: "", date: "" });
      if (date && date !== (node.reference_date ?? node.planned_start ?? node.scheduled_date ?? node.deadline ?? node.planned_end)) void moveDate(node, date);
    };
    const cancel = () => { cleanup(); setDragging({ id: "", date: "" }); };
    const escape = (next: KeyboardEvent) => { if (next.key === "Escape") cancel(); };
    globalThis.window.addEventListener("pointermove", move, { passive: false });
    globalThis.window.addEventListener("pointerup", finish);
    globalThis.window.addEventListener("pointercancel", cancel);
    globalThis.window.addEventListener("keydown", escape);
    dragCleanup.current = cleanup;
  };
  const card = (node: PlanNode) => <div role="button" tabIndex={0} aria-label={node.title} className={`plan-timeline-reference-card${dragging.id === node.id ? " is-dragging" : ""}`} data-review-state={statusFor(node)} onPointerDown={event => startDrag(node, event)} onDoubleClick={() => open(node)} onKeyDown={event => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); open(node); } }}><strong>{referenceTitle(node.title)}</strong><span className="plan-path-hint" tabIndex={0} title={pathFor(node)} data-path={pathFor(node)} aria-label={pathFor(node)} onDoubleClick={event => event.stopPropagation()} onKeyDown={event => event.stopPropagation()}>?</span></div>;
  return <section className="plan-route" aria-label={t("连续时间轴")}>
    <p className="plan-route-caption">{t("沿一条线查看先后；空间不足时自动折行。节点间距不代表时长。")}</p>
    <div className="plan-route-frame" ref={frame} style={{ "--route-columns": columns } as CSSProperties}>
      <svg className="plan-route-line" viewBox={"0 0 " + line.width + " " + line.height} preserveAspectRatio="none" aria-hidden="true"><path d={line.path} /></svg>
      <div className="plan-route-rows">{rows.map((row, index) => <ol className={"plan-route-row" + (index % 2 ? " is-return" : "")} key={row[0].date} aria-label={t("时间轴第 {number} 行", { number: index + 1 })}>{row.map(stop => <li className={`plan-route-stop${dragging.date === stop.date ? " is-drop-target" : ""}`} key={stop.date} data-date={stop.date} data-schedule-date={stop.date}>
        <span className="plan-route-dot" aria-hidden="true" /><time dateTime={stop.date}>{stop.date}</time>
        {stop.nodes.length ? <div className="plan-route-actions">{stop.nodes.map(node => <div key={node.id}>{card(node)}</div>)}</div> : <span className="plan-route-boundary">{t(stop.date === window.start ? "观察起点" : "观察终点")}</span>}
      </li>)}</ol>)}</div>
    </div>
    {!stops.some(stop => stop.nodes.length) && <div className="plan-route-empty"><p>{t("这个窗口内还没有明确区间。")}</p><span>{t("不确定的方向可以先保留在大纲，不需要制造精确日期。")}</span></div>}
    {!edited && error && <p role="alert" className="plan-inline-error">{t(error)}</p>}
    {edited && <PlanDialog title={edited.title} onClose={() => !saving && setEditing(null)}><div className="plan-timeline-editor"><ReferenceStatusControl name={edited.title} value={statusFor(edited)} onChange={value => onStatusChange?.(edited, value)} /><label>{t("参考日期")}<input type="date" required disabled={busy || saving || !onDateChange} value={edited.reference_date ?? edited.planned_start ?? edited.scheduled_date ?? edited.deadline ?? edited.planned_end ?? ""} onChange={event => void moveDate(edited, event.target.value)} /></label>{error && <p role="alert" className="plan-inline-error">{t(error)}</p>}</div></PlanDialog>}
  </section>;
}
