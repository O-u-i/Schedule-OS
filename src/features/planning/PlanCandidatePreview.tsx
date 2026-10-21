import { useId, useState, type KeyboardEvent, type ReactNode } from "react";
import { addDays, parseLocalDate, startOfWeek, todayKey, toLocalDateKey } from "../../shared/dates";
import { useI18n } from "../../shared/i18n";
import type { PackagePreview, PlanNode, PlanSnapshot } from "./types";
import { appointmentLabel, comparePlanNodes, hasUnknownAppointmentDuration, validAppointment, capacitySummary, fixedMinutesInWeek, formatMinutes, HORIZONS, includeNodeAncestors, observationWindow, overlapsWindow, type Horizon } from "./viewDomain";
import "./candidate-preview.css";

interface Props { preview: PackagePreview; snapshot: PlanSnapshot }
const statuses: Record<string, string> = { draft: "草案", active: "进行中", achieved: "已达成", paused: "已暂停", archived: "已归档", not_started: "未开始", in_progress: "进行中", completed: "已完成", blocked: "受阻", skipped: "已跳过" };
const text = (value: unknown) => typeof value === "string";
const nullableDate = (value: unknown) => value === null || typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value);
const minutes = (value: unknown) => value === null || typeof value === "number" && Number.isFinite(value) && value >= 0;
function validCandidate(preview: PackagePreview, snapshot: PlanSnapshot): preview is PackagePreview & { candidate_snapshot: PlanSnapshot } {
  const candidate = preview.candidate_snapshot;
  if (!candidate || preview.already_applied || !text(preview.master_id) || !preview.master_id || preview.master_id !== snapshot.master_id || candidate.master_id !== snapshot.master_id) return false;
  if (![snapshot.revision, preview.current_revision, preview.base_revision, candidate.revision].every(value => Number.isSafeInteger(value) && value >= 0) || snapshot.revision !== preview.current_revision || preview.current_revision !== preview.base_revision || candidate.revision < snapshot.revision) return false;
  const arrays = [candidate.goals, candidate.projects, candidate.nodes, candidate.commitments, candidate.budgets, candidate.constraints, candidate.evidence];
  if (!arrays.every(Array.isArray) || arrays.some(rows => rows.some(row => !row || typeof row !== "object"))) return false;
  const unique = (rows: { id: string }[]) => rows.every(row => text(row.id) && row.id.length > 0) && new Set(rows.map(row => row.id)).size === rows.length;
  if (![candidate.goals, candidate.projects, candidate.nodes, candidate.commitments, candidate.constraints, candidate.evidence].every(unique)) return false;
  return candidate.goals.every(row => text(row.title) && text(row.description) && text(row.success_criteria) && (row.parent_id === null || text(row.parent_id)) && [row.planned_start, row.planned_end, row.hard_deadline].every(nullableDate)) && candidate.projects.every(row => text(row.name) && text(row.description) && (row.goal_id === null || text(row.goal_id))) && candidate.nodes.every(row => text(row.title) && text(row.project_id) && text(row.description) && text(row.acceptance_criteria) && (row.parent_id === null || text(row.parent_id)) && text(row.status) && text(row.node_type) && minutes(row.estimate_minutes) && validAppointment(row) && [row.planned_start, row.planned_end, row.deadline, row.scheduled_date].every(nullableDate)) && candidate.commitments.every(row => text(row.node_id) && /^\d{4}-\d{2}-\d{2}$/.test(row.week_start) && ["proposed", "adopted", "released"].includes(row.status) && (row.planned_minutes === null || Number.isFinite(row.planned_minutes) && row.planned_minutes >= 0)) && candidate.budgets.every(row => text(row.week_start) && text(row.note) && (row.capacity_minutes === null || Number.isFinite(row.capacity_minutes) && row.capacity_minutes >= 0)) && candidate.constraints.every(row => text(row.title) && Number.isInteger(row.day_of_week) && row.day_of_week >= 1 && row.day_of_week <= 7 && Number.isInteger(row.start_minute) && Number.isInteger(row.end_minute) && row.start_minute >= 0 && row.end_minute <= 1440 && row.start_minute < row.end_minute && text(row.status) && [row.start_date, row.end_date].every(nullableDate));
}

export function PlanCandidatePreview({ preview, snapshot }: Props) {
  const { t, locale } = useI18n();
  const [horizon, setHorizon] = useState<Horizon>("7d");
  const id = useId();
  if (!validCandidate(preview, snapshot)) return <section className="candidate-preview candidate-preview--unavailable" aria-label={t("候选计划只读预览")}><h3>{t("暂不能展示候选计划")}</h3><p>{t("候选快照缺失、身份不匹配或主本版本已变化。请重新读取并预览；下方字段差异仍可核对，此提示不授权采用。")}</p></section>;
  const candidate = preview.candidate_snapshot;
  const window = observationWindow(todayKey(), horizon);
  const visible = includeNodeAncestors(candidate.nodes.filter(node => overlapsWindow(node.planned_start ?? node.scheduled_date, node.planned_end ?? node.deadline ?? node.scheduled_date, window)), candidate.nodes).sort(comparePlanNodes);
  const emittedNodes = new Set<string>();
  const emittedProjects = new Set<string>();
  const emittedGoals = new Set<string>();
  const date = (value: string | null) => value || t("日期待定");
  const status = (value: string) => t(Object.hasOwn(statuses, value) ? statuses[value] : value);
  const renderNode = (node: PlanNode): ReactNode => {
    if (emittedNodes.has(node.id)) return null;
    emittedNodes.add(node.id);
    const children = visible.filter(child => child.parent_id === node.id && child.project_id === node.project_id);
    return <details className={`candidate-node ${node.node_type === "container" ? "candidate-node--group" : ""}`} key={node.id} open><summary><strong>{node.title}</strong>{node.metadata_warning && <span>{t("行动元数据需要核对")}</span>}<span>{node.node_type === "container" ? t("分组 · 不计进度") : status(node.status)}</span></summary><div className="candidate-node__body"><dl><div><dt>{t("下一步 / 阻塞说明")}</dt><dd>{node.description || t("下一步待补充")}</dd></div><div><dt>{t("验收条件")}</dt><dd>{node.acceptance_criteria || t("验收条件待确认")}</dd></div><div><dt>{t("计划区间")}</dt><dd>{appointmentLabel(node, locale) ?? `${date(node.planned_start)} — ${date(node.planned_end)}`}</dd></div>{node.scheduled_date && <div><dt>{t("安排日期")}</dt><dd>{node.scheduled_date}</dd></div>}{node.deadline && <div><dt>{t("截止日期")}</dt><dd>{node.deadline}</dd></div>}<div><dt>{t("估时")}</dt><dd>{formatMinutes(node.estimate_minutes, locale)}</dd></div></dl>{children.map(renderNode)}</div></details>;
  };
  const renderProject = (project: PlanSnapshot["projects"][number]): ReactNode => {
    if (emittedProjects.has(project.id)) return null;
    emittedProjects.add(project.id);
    const nodes = visible.filter(node => node.project_id === project.id);
    return <details className="candidate-project" key={project.id} open><summary><strong>{project.name}</strong><span>{t("项目")}</span></summary><div className="candidate-branch"><p className="candidate-original">{project.description}</p>{nodes.filter(node => !node.parent_id || !nodes.some(parent => parent.id === node.parent_id)).map(renderNode)}{nodes.map(renderNode)}{!nodes.length && <p className="candidate-muted">{t("此跨度内没有行动；日期待定的行动始终保留。")}</p>}</div></details>;
  };
  const renderGoal = (goal: PlanSnapshot["goals"][number]): ReactNode => {
    if (emittedGoals.has(goal.id)) return null;
    emittedGoals.add(goal.id);
    return <details className="candidate-goal" key={goal.id} open><summary><strong>{goal.title}</strong><span>{t("目标")}</span></summary><div className="candidate-branch"><p className="candidate-original">{goal.description}</p><dl><div><dt>{t("成果如何验收")}</dt><dd>{goal.success_criteria || t("验收条件待确认")}</dd></div><div><dt>{t("计划区间")}</dt><dd>{date(goal.planned_start)} — {date(goal.planned_end)}</dd></div>{goal.hard_deadline && <div><dt>{t("硬截止")}</dt><dd>{goal.hard_deadline}</dd></div>}</dl>{candidate.projects.filter(project => project.goal_id === goal.id).map(renderProject)}{candidate.goals.filter(child => child.parent_id === goal.id).map(renderGoal)}</div></details>;
  };
  const monday = toLocalDateKey(startOfWeek(parseLocalDate(window.start)));
  const budget = candidate.budgets.find(item => item.week_start === monday);
  const weekly = candidate.commitments.filter(item => item.week_start === monday);
  const adopted = weekly.filter(item => item.status === "adopted");
  const proposed = weekly.filter(item => item.status === "proposed");
  const total = (items: typeof weekly) => items.some(item => item.planned_minutes === null) ? null : items.reduce((sum, item) => sum + (item.planned_minutes ?? 0), 0);
  const fixed = fixedMinutesInWeek(candidate.constraints, monday);
  const capacity = capacitySummary(budget?.capacity_minutes ?? null, fixed, 0, total(adopted) ?? 0, total(adopted) === null || hasUnknownAppointmentDuration(candidate.nodes, { start: monday, end: toLocalDateKey(addDays(parseLocalDate(monday), 6)) }));
  const keyTabs = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const next = event.key === "Home" ? 0 : event.key === "End" ? HORIZONS.length - 1 : event.key === "ArrowRight" ? (index + 1) % HORIZONS.length : event.key === "ArrowLeft" ? (index + HORIZONS.length - 1) % HORIZONS.length : -1;
    if (next < 0) return;
    event.preventDefault(); setHorizon(HORIZONS[next].id);
    event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next]?.focus();
  };
  const clock = (minutes: number) => `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
  return <section className="candidate-preview" aria-label={t("候选计划只读预览")}><header className="candidate-preview__header"><div><h3>{t("候选计划只读预览")}</h3><p>{t("尚未采用 · 不代表实际完成")}</p></div><span>{t("模拟版本 {revision}", { revision: candidate.revision })}</span></header><p className="candidate-muted">{t("这是同一事务模拟后的完整计划，仅供审阅；关闭或切换跨度不会写入主本。")}</p>{candidate.nodes.some(node => node.metadata_warning) && <p className="candidate-muted" role="status">{t("行动元数据需要核对")} · {t("此行动的扩展信息暂不可解析，原始数据已保留。为避免覆盖固定时间，该行动在此编辑器中暂只读；仍可记录投入与执行证据。")}</p>}<div className="candidate-tabs" role="tablist" aria-label={t("候选计划跨度")}>{HORIZONS.map((item, index) => <button type="button" role="tab" key={item.id} id={`${id}-${item.id}`} aria-controls={`${id}-panel`} aria-selected={horizon === item.id} tabIndex={horizon === item.id ? 0 : -1} onClick={() => setHorizon(item.id)} onKeyDown={event => keyTabs(event, index)}>{t(item.label)}</button>)}</div><div role="tabpanel" id={`${id}-panel`} aria-labelledby={`${id}-${horizon}`}><p className="candidate-window">{window.start} — {window.end}</p><div className="candidate-outline">{candidate.goals.filter(goal => !goal.parent_id || !candidate.goals.some(parent => parent.id === goal.parent_id)).map(renderGoal)}{candidate.goals.map(renderGoal)}{candidate.projects.map(renderProject)}{visible.filter(node => !emittedNodes.has(node.id)).map(renderNode)}{!candidate.goals.length && !candidate.projects.length && !visible.length && <p>{t("此跨度内暂无候选内容。")}</p>}</div></div><details className="candidate-context" open><summary>{t("本周容量与固定时段（模拟）")}</summary><p className="candidate-muted">{t("提议不计入已采用投入；以下仅为候选数值，不是新的承诺或可行性保证。")}</p><dl className="candidate-facts"><div><dt>{t("周容量")}</dt><dd>{formatMinutes(budget?.capacity_minutes, locale)}</dd></div><div><dt>{t("固定时段")}</dt><dd>{formatMinutes(fixed, locale)}</dd></div><div><dt>{t("已采用投入（模拟）")}</dt><dd>{formatMinutes(total(adopted), locale)}</dd></div><div><dt>{t("待审提议（不计承诺）")}</dt><dd>{formatMinutes(total(proposed), locale)}</dd></div><div><dt>{t("容量核对")}</dt><dd>{capacity.status === "unverified" ? t("容量未核验") : capacity.status === "over" ? t("模拟投入超出容量") : t("模拟剩余 {hours}", { hours: formatMinutes(capacity.remainingMinutes, locale) })}</dd></div></dl>{hasUnknownAppointmentDuration(candidate.nodes, { start: monday, end: toLocalDateKey(addDays(parseLocalDate(monday), 6)) }) && <p className="candidate-muted" role="note">{t("本周有行动的时长或扩展时间信息待核，未推算固定时长；容量仍未核验。")}</p>}<p className="candidate-muted">{t("仅计算本周；未预留额外缓冲，固定时段真实性与冲突仍需本人核对。")}</p>{budget?.note && <p className="candidate-original">{budget.note}</p>}<ul className="candidate-constraints">{candidate.constraints.filter(item => item.status === "active" && (!item.start_date || item.start_date <= window.end) && (!item.end_date || item.end_date >= window.start)).map(item => <li key={item.id}><strong>{item.title}</strong><span>{new Intl.DateTimeFormat(locale, { weekday: "long" }).format(new Date(2026, 0, 4 + item.day_of_week))} {clock(item.start_minute)}–{clock(item.end_minute)}</span><small>{date(item.start_date)} — {date(item.end_date)}</small></li>)}</ul></details></section>;
}
