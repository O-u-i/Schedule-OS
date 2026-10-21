import { useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { useI18n } from "../../shared/i18n";
import type { EditorTarget } from "./PlanEditor";
import type { PlanNode, PlanSnapshot } from "./types";
import { appointmentLabel, comparePlanNodes, type DateWindow } from "./viewDomain";
import "./plan-timeline.css";

type Entry = { node: PlanNode; kind: string };
type Stop = { date: string; entries: Entry[] };

function routeStops(nodes: PlanNode[], window: DateWindow) {
  const stops = new Map<string, Entry[]>([[window.start, []], [window.end, []]]);
  const undated: PlanNode[] = [];
  const add = (date: string | null, entry: Entry) => {
    if (!date || date < window.start || date > window.end) return;
    const existing = stops.get(date) ?? [];
    if (!existing.some(item => item.node.id === entry.node.id)) existing.push(entry);
    stops.set(date, existing);
  };
  for (const node of nodes.filter(item => item.node_type !== "container").slice().sort(comparePlanNodes)) {
    const first = node.planned_start ?? node.scheduled_date ?? node.deadline ?? node.planned_end;
    if (!first) { undated.push(node); continue; }
    if (node.planned_start) add(node.planned_start, { node, kind: node.planned_end && node.planned_end !== node.planned_start ? "开始" : "计划" });
    if (node.planned_end) add(node.planned_end, { node, kind: "结束" });
    if (node.scheduled_date) add(node.scheduled_date, { node, kind: "安排" });
    if (node.deadline) add(node.deadline, { node, kind: "截止" });
    // A viewing boundary is not a new start date: retain the true endpoints.
    const intervalEnd = node.planned_end ?? node.deadline;
    if (node.planned_start && node.planned_start < window.start && intervalEnd && intervalEnd >= window.start) add(window.start, { node, kind: "持续中" });
  }
  return { stops: Array.from(stops, ([date, entries]): Stop => ({ date, entries: entries.sort((a, b) => comparePlanNodes(a.node, b.node)) })).sort((a, b) => a.date.localeCompare(b.date)), undated };
}

export function PlanTimeline({ snapshot, nodes, window, onEdit }: { snapshot: PlanSnapshot; nodes: PlanNode[]; window: DateWindow; onEdit: (target: EditorTarget) => void }) {
  const { t, locale } = useI18n();
  const frame = useRef<HTMLDivElement>(null);
  const [columns, setColumns] = useState(4);
  const [line, setLine] = useState({ path: "", width: 1, height: 1 });
  const { stops, undated } = useMemo(() => routeStops(nodes, window), [nodes, window]);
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
  }, [columns, stops, locale]);
  const label = (node: PlanNode) => {
    const appointment = appointmentLabel(node, locale);
    if (appointment) return appointment;
    const parts = [node.planned_start && t("开始") + " " + node.planned_start, node.planned_end && t("结束") + " " + node.planned_end, node.scheduled_date && t("安排") + " " + node.scheduled_date, node.deadline && t("截止") + " " + node.deadline].filter(Boolean);
    if (node.planned_start && !node.planned_end && !node.deadline && !node.scheduled_date) parts.push(t("结束时间待定"));
    if (!node.planned_start && node.planned_end) parts.unshift(t("开始日期待定"));
    return parts.join(" · ");
  };
  const card = (node: PlanNode, kind?: string) => <button type="button" className="plan-route-action plan-timeline-item" onClick={() => onEdit({ kind: "node", value: node })}>
    {kind && <span className="plan-route-kind">{t(kind)}</span>}<strong>{node.title}</strong>
    <span>{snapshot.projects.find(project => project.id === node.project_id)?.name}</span>
    <small>{label(node) || t("日期待定")}</small>
  </button>;
  return <section className="plan-route" aria-label={t("连续时间轴")}>
    <p className="plan-route-caption">{t("沿一条线查看先后；空间不足时自动折行。节点间距不代表时长。")}</p>
    <div className="plan-route-frame" ref={frame} style={{ "--route-columns": columns } as CSSProperties}>
      <svg className="plan-route-line" viewBox={"0 0 " + line.width + " " + line.height} preserveAspectRatio="none" aria-hidden="true"><path d={line.path} /></svg>
      <div className="plan-route-rows">{rows.map((row, index) => <ol className={"plan-route-row" + (index % 2 ? " is-return" : "")} key={row[0].date} aria-label={t("时间轴第 {number} 行", { number: index + 1 })}>{row.map(stop => <li className="plan-route-stop" key={stop.date} data-date={stop.date}>
        <span className="plan-route-dot" aria-hidden="true" /><time dateTime={stop.date}>{stop.date}</time>
        {stop.entries.length ? <div className="plan-route-actions">{stop.entries.map(entry => <div key={entry.node.id}>{card(entry.node, entry.kind)}</div>)}</div> : <span className="plan-route-boundary">{t(stop.date === window.start ? "观察起点" : "观察终点")}</span>}
      </li>)}</ol>)}</div>
    </div>
    {!stops.some(stop => stop.entries.length) && <div className="plan-route-empty"><p>{t("这个窗口内还没有明确区间。")}</p><span>{t("不确定的方向可以先保留在大纲，不需要制造精确日期。")}</span></div>}
    {undated.length > 0 && <section className="plan-route-undated" aria-label={t("待排期行动")}><h3>{t("待排期行动")}<span>{undated.length}</span></h3><p>{t("这些行动没有确定日期，未放入时间轴。")}</p><div>{undated.map(node => <div key={node.id}>{card(node)}</div>)}</div></section>}
  </section>;
}
