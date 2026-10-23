import { validAppointment } from "./viewDomain";
import { useI18n } from "../../shared/i18n";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { weekRange, parseLocalDate } from "../../shared/dates";
import { GlideSelect } from "../../shared/components/GlideSelect";
import type { Entity, FixedConstraint, Goal, PlanNode, PlanOperation, PlanProject, PlanSnapshot } from "./types";

export type EditorTarget =
  | { kind: "goal"; value?: Goal } | { kind: "project"; value?: PlanProject }
  | { kind: "node"; value?: PlanNode; projectId?: string; parentId?: string | null; nodeType?: "task" | "container"; note?: boolean } | { kind: "budget" }
  | { kind: "constraint"; value?: FixedConstraint } | { kind: "evidence"; node: PlanNode }
  | { kind: "commitment"; node: PlanNode };

export function PlanDialog({ title, onClose, children, wide = false }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  const { t } = useI18n();
  const root = useRef<HTMLElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    root.current?.querySelector<HTMLElement>("input,select,textarea,button")?.focus();
    const handle = (event: KeyboardEvent) => {
      if (event.key === "Escape") { event.preventDefault(); closeRef.current(); }
      if (event.key !== "Tab") return;
      const elements = [...(root.current?.querySelectorAll<HTMLElement>("button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled),[tabindex='0']") ?? [])];
      const first = elements[0]; const last = elements.at(-1);
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
    };
    document.addEventListener("keydown", handle);
    return () => { document.removeEventListener("keydown", handle); previous?.focus(); };
  }, []);
  return <div className="plan-scrim"><section ref={root} className={`plan-dialog${wide ? " plan-dialog--wide" : ""}`} role="dialog" aria-modal="true" aria-labelledby="plan-dialog-title"><header><h2 id="plan-dialog-title">{title}</h2><button type="button" className="plan-icon-button" aria-label={t("关闭对话框")} onClick={onClose}>×</button></header>{children}</section></div>;
}

const fieldValue = (form: FormData, name: string) => String(form.get(name) ?? "").trim();
const nullable = (form: FormData, name: string) => fieldValue(form, name) || null;
const minutes = (form: FormData, name: string) => fieldValue(form, name) === "" ? null : Math.round(Number(fieldValue(form, name)) * 60);
const clockMinutes = (value: string) => { const [hour, minute] = value.split(":").map(Number); return hour * 60 + minute; };
const clockValue = (value: number) => `${String(Math.floor(value / 60)).padStart(2, "0")}:${String(value % 60).padStart(2, "0")}`;
const TITLES: Record<EditorTarget["kind"], string> = { goal: "目标", project: "项目", node: "行动", budget: "本周容量", constraint: "固定时段", evidence: "追加执行证据", commitment: "本周承诺" };

export function PlanEditor({ target, snapshot, today, busy, onClose, onPreview }: { target: EditorTarget; snapshot: PlanSnapshot; today: string; busy: boolean; onClose: () => void; onPreview: (summary: string, operations: PlanOperation[]) => Promise<void> }) {
  const { t, locale } = useI18n();
  const [error, setError] = useState("");
  const [selectedProject, setSelectedProject] = useState(target.kind === "node" ? target.value?.project_id ?? target.projectId ?? "" : "");
  const errorRef = useRef<HTMLDivElement>(null);
  const week = weekRange(parseLocalDate(today));
  const value = "value" in target ? target.value : undefined;
  const node = target.kind === "node" ? target.value : undefined;
  const isNode = target.kind === "node";
  const isNote = isNode && target.note === true;
  const isFolder = isNode && !node && target.nodeType === "container";
  const title = t(`${value ? "编辑" : "新增"}${isNote ? "笔记" : isFolder ? "文件夹" : TITLES[target.kind]}`);
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault(); setError("");
    const form = new FormData(event.currentTarget);
    const existingCommitment = target.kind === "commitment" ? snapshot.commitments.find((item) => item.node_id === target.node.id && item.week_start === week.start) : undefined;
    const id = value?.id ?? existingCommitment?.id ?? (target.kind === "budget" ? week.start : crypto.randomUUID());
    let data: Record<string, unknown> = {};
    if (target.kind === "goal") data = { title: fieldValue(form, "title"), description: fieldValue(form, "description"), success_criteria: fieldValue(form, "criteria"), parent_id: nullable(form, "parent_id"), planned_start: nullable(form, "start"), planned_end: nullable(form, "end"), hard_deadline: nullable(form, "deadline"), priority: fieldValue(form, "priority"), status: fieldValue(form, "status") };
    if (target.kind === "project") data = { name: fieldValue(form, "title"), description: fieldValue(form, "description"), goal_id: nullable(form, "goal_id"), status: fieldValue(form, "status") };
    if (target.kind === "node" && isFolder) data = { title: fieldValue(form, "title"), description: "", project_id: fieldValue(form, "project_id"), parent_id: nullable(form, "parent_id"), node_type: "container", status: "not_started", planned_start: null, planned_end: null, deadline: null, estimate_minutes: null, appointment_start_minute: null, acceptance_criteria: "", include_in_progress: 0 };
    if (target.kind === "node" && isNote) data = { title: fieldValue(form, "title"), description: fieldValue(form, "description"), project_id: fieldValue(form, "project_id"), parent_id: nullable(form, "parent_id"), node_type: "task", status: "skipped", planned_start: null, planned_end: null, deadline: null, estimate_minutes: null, appointment_start_minute: null, acceptance_criteria: "", include_in_progress: 0 };
    if (target.kind === "node" && !isFolder && !isNote) data = { title: fieldValue(form, "title"), description: fieldValue(form, "description"), project_id: fieldValue(form, "project_id"), parent_id: nullable(form, "parent_id"), node_type: fieldValue(form, "node_type"), status: fieldValue(form, "status"), planned_start: nullable(form, "start"), planned_end: nullable(form, "end"), deadline: nullable(form, "deadline"), estimate_minutes: minutes(form, "estimate"), appointment_start_minute: fieldValue(form, "appointment_start") ? clockMinutes(fieldValue(form, "appointment_start")) : null, acceptance_criteria: fieldValue(form, "criteria") };
    if (target.kind === "budget") data = { capacity_minutes: minutes(form, "capacity"), note: fieldValue(form, "note") };
    if (target.kind === "constraint") data = { title: fieldValue(form, "title"), day_of_week: Number(fieldValue(form, "day")), start_minute: clockMinutes(fieldValue(form, "time_start")), end_minute: clockMinutes(fieldValue(form, "time_end")), start_date: nullable(form, "start"), end_date: nullable(form, "end"), status: fieldValue(form, "status") };
    if (target.kind === "evidence") data = { node_id: target.node.id, schedule_id: null, locator: fieldValue(form, "locator"), note: fieldValue(form, "note"), source: "manual", verification: fieldValue(form, "verification") };
    if (target.kind === "commitment") data = { node_id: target.node.id, week_start: week.start, planned_minutes: minutes(form, "estimate"), status: fieldValue(form, "status") };
    if (data.planned_start && data.planned_end && String(data.planned_end) < String(data.planned_start)) { setError("结束日期不能早于开始日期。"); requestAnimationFrame(() => errorRef.current?.focus()); return; }
    if (target.kind === "node" && !validAppointment(data as unknown as PlanNode)) { setError("固定开始时间需要开始日期，结束日期只能留空或与开始日期相同。"); requestAnimationFrame(() => errorRef.current?.focus()); return; }
    if (target.kind === "constraint" && Number(data.end_minute) <= Number(data.start_minute)) { setError("结束时间须晚于开始时间；跨午夜请拆为两条。"); requestAnimationFrame(() => errorRef.current?.focus()); return; }
    try { await onPreview(title, [{ entity: target.kind as Entity, action: target.kind === "evidence" ? "append" : "upsert", id, data }]); } catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)); requestAnimationFrame(() => errorRef.current?.focus()); }
  };
  const goal = target.kind === "goal" ? target.value : undefined;
  const project = target.kind === "project" ? target.value : undefined;
  const constraint = target.kind === "constraint" ? target.value : undefined;
  const budget = snapshot.budgets.find((item) => item.week_start === week.start);
  if (node?.metadata_warning) return <PlanDialog title={title} onClose={onClose}><p><strong>{node.title}</strong></p><p className="plan-notice plan-notice--warning" role="status">{t("此行动的扩展信息暂不可解析，原始数据已保留。为避免覆盖固定时间，该行动在此编辑器中暂只读；仍可记录投入与执行证据。")}</p></PlanDialog>;
  return <PlanDialog title={title} onClose={onClose}><form className="plan-form" onSubmit={(event) => void submit(event)}>
    {error && <div className="plan-notice plan-notice--error" role="alert" tabIndex={-1} ref={errorRef}>{t(error)}</div>}
    {["goal", "project", "node", "constraint"].includes(target.kind) && <label>{t(isFolder ? "文件夹名称" : isNote ? "笔记标题" : "名称")}<input name="title" required maxLength={200} defaultValue={goal?.title ?? project?.name ?? node?.title ?? constraint?.title ?? ""} /></label>}
    {target.kind === "project" && <label>{t("所属目标")}<GlideSelect name="goal_id" defaultValue={project?.goal_id ?? ""}><option value="">{t("暂不关联目标")}</option>{snapshot.goals.filter((item) => item.status !== "archived").map((item) => <option key={item.id} value={item.id}>{item.title}</option>)}</GlideSelect></label>}
    {target.kind === "goal" && <label>{t("上级目标")}<GlideSelect name="parent_id" defaultValue={goal?.parent_id ?? ""}><option value="">{t("顶层目标")}</option>{snapshot.goals.filter((item) => item.id !== goal?.id && item.status !== "archived").map((item) => <option key={item.id} value={item.id}>{item.title}</option>)}</GlideSelect></label>}
    {target.kind === "node" && (isFolder || isNote) && <><input type="hidden" name="project_id" value={node?.project_id ?? target.projectId ?? ""} /><input type="hidden" name="parent_id" value={node?.parent_id ?? target.parentId ?? ""} /></>}
    {target.kind === "node" && !isFolder && !isNote && <>{node && <input type="hidden" name="project_id" value={node.project_id} />}<label>{t("所属项目")}<GlideSelect name="project_id" required value={selectedProject} onChange={(event) => setSelectedProject(event.target.value)} disabled={Boolean(node)}><option value="" disabled>{t("选择项目")}</option>{snapshot.projects.filter((item) => !item.archived_at).map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</GlideSelect></label><div className="plan-form-grid"><label>{t("类型")}<GlideSelect name="node_type" defaultValue={node?.node_type ?? target.nodeType ?? "task"}><option value="task">{t("可执行行动")}</option><option value="milestone">{t("里程碑")}</option><option value="container">{t("分组（不计进度）")}</option></GlideSelect></label><label>{t("上级分组")}<GlideSelect name="parent_id" defaultValue={node?.parent_id ?? target.parentId ?? ""}><option value="">{t("无")}</option>{snapshot.nodes.filter((item) => item.node_type === "container" && item.id !== node?.id && item.project_id === selectedProject).map((item) => <option key={item.id} value={item.id}>{item.title}</option>)}</GlideSelect></label></div></>}
    {(["goal", "project"].includes(target.kind) || isNote || isNode && !isFolder) && <label>{t(isNote ? "笔记内容" : "说明 / 下一步")}<textarea name="description" rows={isNote ? 7 : 3} defaultValue={goal?.description ?? project?.description ?? node?.description ?? ""} /></label>}
    {(target.kind === "goal" || isNode && !isFolder && !isNote) && <><label>{t("判断依据")}<textarea name="criteria" rows={2} placeholder={t("填写可量化依据或依赖")} defaultValue={goal?.success_criteria ?? node?.acceptance_criteria ?? ""} /></label><div className="plan-form-grid"><label>{t("计划开始")}<input type="date" name="start" defaultValue={goal?.planned_start ?? node?.planned_start ?? ""} /></label><label>{t("计划结束")}<input type="date" name="end" defaultValue={goal?.planned_end ?? node?.planned_end ?? ""} /></label></div><label>{t("硬截止（没有则留空）")}<input type="date" name="deadline" defaultValue={goal?.hard_deadline ?? node?.deadline ?? ""} /></label></>}
    {isNode && !isFolder && !isNote && <><label>{t("固定开始时间（可留空）")}<input type="time" name="appointment_start" step="60" defaultValue={node?.appointment_start_minute == null ? "" : clockValue(node.appointment_start_minute)} /></label><p className="plan-helper">{t("只记录开始时刻，不推算结束或占用时长；未知结束仍需核对容量。")}</p></>}
    {target.kind === "goal" && <div className="plan-form-grid"><label>{t("优先级")}<GlideSelect name="priority" defaultValue={goal?.priority ?? "normal"}><option value="low">{t("低")}</option><option value="normal">{t("普通")}</option><option value="high">{t("高")}</option></GlideSelect></label><label>{t("状态")}<GlideSelect name="status" defaultValue={goal?.status ?? "draft"}><option value="draft">{t("草案")}</option><option value="active">{t("进行中")}</option><option value="achieved">{t("已达成")}</option><option value="paused">{t("暂停")}</option><option value="archived">{t("归档")}</option></GlideSelect></label></div>}
    {target.kind === "project" && <label>{t("状态")}<GlideSelect name="status" defaultValue={project?.status ?? "active"}><option value="active">{t("进行中")}</option><option value="paused">{t("暂停")}</option><option value="completed">{t("完成")}</option></GlideSelect></label>}
    {isNode && !isFolder && !isNote && <div className="plan-form-grid"><label>{t("预计投入（小时）")}<input type="number" min="0" step="0.25" name="estimate" placeholder={t("留空即未核验")} defaultValue={node?.estimate_minutes == null ? "" : node.estimate_minutes / 60} /></label><label>{t("执行状态")}<GlideSelect name="status" defaultValue={node?.status ?? "not_started"}><option value="not_started">{t("未开始")}</option><option value="in_progress">{t("进行中")}</option><option value="completed">{t("已完成")}</option><option value="blocked">{t("阻塞")}</option><option value="skipped">{t("跳过")}</option></GlideSelect></label></div>}
    {target.kind === "budget" && <><p className="plan-helper">{week.start} {t(" 至 ")}{week.end}{t("。填写本周可统筹总小时；固定时段将单独扣除。没有核实就留空，不默认空闲。")}</p><label>{t("本周可统筹总小时")}<input type="number" min="0" max="168" step="0.5" name="capacity" defaultValue={budget?.capacity_minutes == null ? "" : budget.capacity_minutes / 60} /></label><label>{t("依据 / 缓冲说明")}<textarea name="note" rows={3} defaultValue={budget?.note ?? ""} /></label></>}
    {target.kind === "constraint" && <><div className="plan-form-grid"><label>{t("星期")}<GlideSelect name="day" defaultValue={constraint?.day_of_week ?? 1}>{[1, 2, 3, 4, 5, 6, 7].map((day, index) => <option key={day} value={index + 1}>{new Intl.DateTimeFormat(locale, { weekday: "long" }).format(new Date(2026, 0, index + 5))}</option>)}</GlideSelect></label><label>{t("状态")}<GlideSelect name="status" defaultValue={constraint?.status ?? "active"}><option value="active">{t("启用")}</option><option value="inactive">{t("停用")}</option></GlideSelect></label><label>{t("开始")}<input type="time" name="time_start" required defaultValue={clockValue(constraint?.start_minute ?? 540)} /></label><label>{t("结束")}<input type="time" name="time_end" required defaultValue={clockValue(constraint?.end_minute ?? 600)} /></label><label>{t("起始日（可空）")}<input type="date" name="start" defaultValue={constraint?.start_date ?? ""} /></label><label>{t("终止日（可空）")}<input type="date" name="end" defaultValue={constraint?.end_date ?? ""} /></label></div><p className="plan-helper">{t("重复约束用于容量核验，不自动复制为行动；跨午夜请拆为两条。")}</p></>}
    {target.kind === "evidence" && <><p className="plan-helper">{t("行动：")}{target.node.title}{t("。仅追加，不覆盖历史；文件生成不等于目标已经达成。")}</p><label>{t("证据位置")}<input name="locator" maxLength={2048} placeholder={t("文件路径、报告章节或可核实的记录")} /></label><label>{t("实际结果 / 说明")}<textarea name="note" required rows={4} /></label><label>{t("确认状态")}<GlideSelect name="verification" defaultValue="pending"><option value="pending">{t("待用户确认")}</option><option value="accepted">{t("我已核实接受")}</option><option value="rejected">{t("未通过验收")}</option></GlideSelect></label></>}
    {target.kind === "commitment" && <><p className="plan-helper">{target.node.title} · {week.start} {t(" 至 ")}{week.end}{t("。已有承诺不会隐式释放，请在列表中明确释放。")}</p><label>{t("本周投入（小时）")}<input type="number" name="estimate" min="0" step="0.25" defaultValue={target.node.estimate_minutes == null ? "" : target.node.estimate_minutes / 60} /></label><label>{t("承诺状态")}<GlideSelect name="status" defaultValue="proposed"><option value="proposed">{t("提议（暂不占容量）")}</option><option value="adopted">{t("采用为本周承诺")}</option></GlideSelect></label></>}
    <footer><button type="button" className="plan-button" onClick={onClose} disabled={busy}>{t("取消")}</button><button className="plan-button plan-button--primary" disabled={busy}>{busy ? t("正在校验…") : t("预览变更")}</button></footer>
  </form></PlanDialog>;
}
