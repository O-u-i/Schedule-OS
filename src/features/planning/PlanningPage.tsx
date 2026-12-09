import { useI18n } from "../../shared/i18n";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { todayKey, parseLocalDate } from "../../shared/dates";
import { toErrorMessage } from "../../shared/errors";
import { PlanDialog, PlanEditor, type EditorTarget } from "./PlanEditor";
import { planService } from "./planService";
import { GlideSelect } from "../../shared/components/GlideSelect";
import { PlanCandidatePreview } from "./PlanCandidatePreview";
import { PlanTimeline } from "./PlanTimeline";
import { useTimelineDay } from "../timeline/timelineDates";
import { PlanFolderExplorer } from "./PlanFolderExplorer";
import { ReferenceStatusControl, type ReferenceEntity, type RenderReferenceStatus, type ReferenceStatus } from "./ReferenceStatusControl";
import { WeeklyReference } from "./WeeklyReference";
import { usePlanWorkspace } from "./usePlanWorkspace";
import { useProjectFolders } from "../worktree/useProjectFolders";
import { PeekRating } from "../../shared/components/PeekRating";
import { SpringCheck } from "../../shared/components/SpringCheck";
import { projectService } from "../projects/projectService";
import { workTreeService } from "../worktree/workTreeService";
import type { ProjectFolderCatalog } from "../worktree/types";
import { appointmentLabel, comparePlanNodes, referenceTitle, includeNodeAncestors, HORIZONS, observationWindow, nodeInWindow, partitionFocusNodes, shortDate, type Horizon } from "./viewDomain";
import type { Goal, PackagePreview, PlanNode, PlanOperation, PlanProject, PlanSnapshot } from "./types";
import "./planning.css";

type View = "focus" | "outline" | "timeline" | "weekly";
const PLAN_REFERENCE_STATUS_KEY = "scheduleos.plan-reference-status.v1";
const PLAN_RATING_KEY = "scheduleos.plan-project-rating.v1";
const SHOW_ARCHIVED_REFERENCES_KEY = "scheduleos.show-archived-references.v1";
type PlanReferenceStatuses = Record<string, ReferenceStatus>;
function referenceEntityKey(entity: ReferenceEntity, id: string) { return `${entity}:${id}`; }
function readPlanReferenceStatuses(): PlanReferenceStatuses {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(PLAN_REFERENCE_STATUS_KEY) ?? "{}");
    if (!saved || typeof saved !== "object" || Array.isArray(saved)) return {};
    return Object.fromEntries(Object.entries(saved).filter(([, value]) => ["unseen", "completed", "referenced"].includes(String(value)))) as PlanReferenceStatuses;
  } catch { return {}; }
}
function readPlanRatings(): Record<string, number> {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(PLAN_RATING_KEY) ?? "{}");
    if (!saved || typeof saved !== "object" || Array.isArray(saved)) return {};
    return Object.fromEntries(Object.entries(saved).map(([id, value]) => [id, Math.max(0, Math.min(5, Number(value) || 0))]));
  } catch { return {}; }
}
const ENTITY: Record<string, string> = { goal: "目标", project: "项目", node: "行动", commitment: "周承诺", budget: "容量", constraint: "固定时段", evidence: "证据" };
const VIEW_COPY = { focus: ["今日 / 本周", "从眼前的一步，走向重要的事。"], outline: ["目标大纲", "方向、成果与行动，放在同一条线上。"], timeline: ["时间线", "看清先后，也给不确定性留出空间。"], weekly: ["每周作息参考", "七天时间安排作参考，具体打卡任务由你手动添加。"] };

export function PlanningPage({ view = "focus", liveMaster = false }: { view?: View; liveMaster?: boolean }) {
  const { t, locale } = useI18n();
  const nativeAvailable = "__TAURI_INTERNALS__" in window;
  const { snapshot, loading, error, reload, readForPreview } = usePlanWorkspace({ pollLive: nativeAvailable });
  const foldersState = useProjectFolders();
  const [horizon, setHorizon] = useState<Horizon | "all">("all");
  const [editor, setEditor] = useState<EditorTarget | null>(null);
  const editorBase = useRef<PlanSnapshot | null>(null);
  const [preview, setPreview] = useState<PackagePreview | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState("");
  const [notice, setNotice] = useState("");
  const [search, setSearch] = useState("");
  const [scope, setScope] = useState("goals");
  const [referenceStatuses, setReferenceStatuses] = useState(readPlanReferenceStatuses);
  const [ratings, setRatings] = useState(readPlanRatings);
  const [sortByRating, setSortByRating] = useState(false);
  const [showArchivedReferences, setShowArchivedReferences] = useState(() => {
    try { return localStorage.getItem(SHOW_ARCHIVED_REFERENCES_KEY) !== "false"; } catch { return true; }
  });
  const changeReferenceStatus = (entity: ReferenceEntity, id: string, status: ReferenceStatus) => {
    const next = { ...referenceStatuses, [referenceEntityKey(entity, id)]: status };
    setReferenceStatuses(next);
    try { localStorage.setItem(PLAN_REFERENCE_STATUS_KEY, JSON.stringify(next)); }
    catch { setActionError(t("参考状态未能保存，当前选择仅保留在本次窗口。")); }
  };
  const renderReferenceStatus: RenderReferenceStatus = (entity, id, name) => <ReferenceStatusControl key={referenceEntityKey(entity, id)} name={name} value={referenceStatuses[referenceEntityKey(entity, id)] ?? "unseen"} onChange={status => changeReferenceStatus(entity, id, status)} />;
  const timelineDay = useTimelineDay(view === "timeline");
  const today = view === "timeline" ? timelineDay : todayKey();
  const selectedWindow = observationWindow(today, view === "focus" || horizon === "all" ? "7d" : horizon);
  const projects = snapshot?.projects.filter((item) => !item.archived_at || (showArchivedReferences && (view === "outline" || view === "timeline"))) ?? [];
  const goals = snapshot?.goals.filter(item => item.status !== "archived") ?? [];
  const activeGoalIds = new Set(goals.map(goal => goal.id));
  const scopedGoalIds = new Set<string>();
  const visitGoal = (id: string) => {
    if (scopedGoalIds.has(id)) return;
    scopedGoalIds.add(id);
    goals.filter(goal => goal.parent_id === id).forEach(goal => visitGoal(goal.id));
  };
  if (scope !== "goals" && activeGoalIds.has(scope)) visitGoal(scope);
  const scopedGoals = scope === "goals" ? goals : goals.filter(goal => scopedGoalIds.has(goal.id)).map(goal => goal.id === scope ? { ...goal, parent_id: null } : goal);
  const scopedProjects = projects.filter(project => liveMaster
    ? scope === "goals" || foldersState.catalog.projectFolderIds[project.id] === scope
    : Boolean(project.goal_id && activeGoalIds.has(project.goal_id) && (scope === "goals" || scopedGoalIds.has(project.goal_id))));
  const metadataWarningCount = snapshot?.nodes.filter((node) => node.metadata_warning && scopedProjects.some((project) => project.id === node.project_id)).length ?? 0;
  const outlineNodes = snapshot?.nodes.slice().sort(comparePlanNodes).filter((node) => scopedProjects.some((project) => project.id === node.project_id) && `${node.title} ${node.description}`.toLocaleLowerCase().includes(search.toLocaleLowerCase())) ?? [];
  const anchors = outlineNodes.filter(node => node.node_type !== "container").map(node => node.reference_date ?? node.planned_start ?? node.scheduled_date ?? node.deadline ?? node.planned_end).filter((date): date is string => Boolean(date)).sort();
  const dateWindow = view !== "focus" && horizon === "all" && anchors.length ? { start: anchors[0], end: anchors.at(-1)! } : selectedWindow;
  const nodes = outlineNodes.filter((node) => horizon === "all" && view !== "focus" || nodeInWindow(node, dateWindow, view === "timeline" || view === "outline"));

  const focusNodes = partitionFocusNodes(nodes, today, dateWindow);
  const todayNodes = focusNodes.today;
  const focusReferences = snapshot?.nodes.filter(node => {
    const project = snapshot.projects.find(item => item.id === node.project_id);
    const date = node.reference_date ?? node.planned_start ?? node.scheduled_date ?? node.deadline ?? node.planned_end;
    return node.node_type !== "container" && Boolean(project?.goal_id && activeGoalIds.has(project.goal_id)) && Boolean(date && date >= today && date <= selectedWindow.end) && Boolean(project?.archived_at || node.reference_date);
  }).sort(comparePlanNodes) ?? [];
  const openPreview = async (summary: string, operations: PlanOperation[]) => {
    const base = editorBase.current ?? snapshot;
    if (!base) return;
    setBusy(true); setActionError("");
    try { setPreview(await planService.previewManual(base, summary, operations)); setConfirmed(false); setEditor(null); } finally { setBusy(false); }
  };
  const run = async (work: () => Promise<void>) => {
    setBusy(true); setActionError(""); setNotice("");
    try { await work(); } catch (cause) { setActionError(toErrorMessage(cause)); } finally { setBusy(false); }
  };
  const previewStale = Boolean(preview && (!snapshot || snapshot.revision !== preview.current_revision || (preview.master_id !== undefined && preview.master_id !== snapshot.master_id) || (!preview.already_applied && preview.base_revision !== preview.current_revision)));
  const acceptPreview = () => void run(async () => {
    if (!preview || previewStale) return;
    const result = await planService.apply(preview, confirmed);
    setPreview(null);
    setNotice(result.already_applied ? "这份计划包已经采用，未重复生成。" : "变更已保存到主本。");
    if (result.snapshot_stale) setActionError(`主本已保存，但反馈快照尚未更新。${String(result.export_error ?? "请重试导出。")}`);
    await reload();
  });
  const showEditor = (target: EditorTarget) => { editorBase.current = snapshot; setActionError(""); setEditor(target); };
  const moveReferenceDate = async (node: PlanNode, date: string) => {
    if (busy) return;
    setBusy(true); setActionError("");
    try {
      const fresh = await readForPreview();
      const current = fresh.nodes.find(item => item.id === node.id);
      if (!current || (current.reference_date ?? null) !== (node.reference_date ?? null)) throw new Error(t("行动已变更，请刷新后重试。"));
      const candidate = await planService.previewManual(fresh, t("调整参考日期"), [{ entity: "node", action: "upsert", id: node.id, data: { reference_date: date } }]);
      if (candidate.requires_confirmation || candidate.risks.length) throw new Error(t("此变更涉及执行或硬截止，未自动保存。请在目标大纲核对。"));
      const result = await planService.apply(candidate, false);
      if (result.snapshot_stale) setActionError(t("参考日期已保存，但反馈快照尚未更新。请到设置重新导出。"));
      await reload();
    } finally { setBusy(false); }
  };
  const referencePath = (node: PlanNode) => {
    const project = snapshot?.projects.find(item => item.id === node.project_id);
    const ancestors: string[] = [];
    const visited = new Set([node.id]);
    let parent = snapshot?.nodes.find(item => item.id === node.parent_id);
    while (parent && !visited.has(parent.id)) { ancestors.unshift(parent.title); visited.add(parent.id); parent = snapshot?.nodes.find(item => item.id === parent?.parent_id); }
    const directions: string[] = [];
    let goal = snapshot?.goals.find(item => item.id === project?.goal_id);
    while (goal && !visited.has(goal.id)) { directions.unshift(goal.title); visited.add(goal.id); goal = snapshot?.goals.find(item => item.id === goal?.parent_id); }
    return [...directions, project?.name, ...ancestors, node.title].filter(Boolean).join(" / ");
  };
  const checkAction = (node: PlanNode, checked: boolean) => void run(async () => {
    const { graph } = await workTreeService.load(node.project_id);
    const current = graph.nodes.find((item) => item.id === node.id);
    if (!current) throw new Error("行动已变更，请刷新后重试。");
    await workTreeService.updateNode(node.id, {
      title: current.title,
      description: current.description,
      status: checked ? "completed" : "not_started",
      weight: current.weight,
      includeInProgress: current.includeInProgress,
      isOptional: current.isOptional,
      nodeType: current.nodeType,
      positionX: current.positionX,
      positionY: current.positionY,
      width: current.width,
      height: current.height,
      deadline: current.deadline
    });
    await reload();
  });
  return <div className="planning-page">
    <header className="plan-page-header"><div><p className="plan-date">{new Intl.DateTimeFormat(locale, { month: "long", day: "numeric", weekday: "long" }).format(parseLocalDate(today))}<span>{Intl.DateTimeFormat().resolvedOptions().timeZone}</span></p><h1>{t(liveMaster ? "主本时间线" : VIEW_COPY[view][0])}</h1><p>{t(liveMaster ? "查看 ScheduleOS 已保存的行动参考日期；Markdown 参考排期不会随之修改。" : VIEW_COPY[view][1])}</p></div><div className="plan-header-actions"><button className="plan-button" disabled={loading || busy} onClick={() => void reload()}>{loading ? t("正在刷新…") : t("刷新")}</button>{view === "outline" && <button className="plan-button plan-button--primary" disabled={!snapshot || busy} onClick={() => showEditor({ kind: "goal" })}>{t("新增目标")}</button>}</div></header>
    {(error || actionError) && <div className="plan-notice plan-notice--error" role="alert">{t(actionError || error)}<button className="plan-link" disabled={busy} onClick={() => void reload()}>{t("重试读取")}</button></div>}
    {notice && <div className="plan-notice" role="status">{t(notice)}</div>}
    {!snapshot && loading && <div className="plan-loading" role="status"><div /><p>{t("正在读取本机计划主本…")}</p></div>}
    {!snapshot && !loading && <div className="plan-empty"><h2>{t("暂时无法读取计划")}</h2><p>{t("无法读取本机计划数据。请先查看上方错误并重新读取；此页面不会创建演示数据或覆盖现有项目。")}</p><p>{t("如需恢复备份，请打开设置中的“数据迁移与恢复”，核对数据包后再确认恢复；不要手动替换正在使用的数据库。")}</p><button className="plan-button" onClick={() => void reload()}>{t("重新读取")}</button><Link to="/calendar">{t("打开原日历")}</Link><Link to="/settings">{t("打开数据恢复设置")}</Link></div>}
    {snapshot && <>
      {(view === "outline" || view === "timeline") && metadataWarningCount > 0 && <div className="plan-notice plan-notice--warning" role="status"><strong>{t("行动元数据需要核对")}</strong><span>{t("有 {count} 个旧行动的扩展元数据不符合当前解析规则，或固定开始分钟无效。原值未修改；每次读取都会重新检查，所以提示会持续显示。这不是主本缺失，也不能据此断定原始内容丢失。", { count: metadataWarningCount })}</span><Link className="plan-link" to="/settings">{t("打开数据恢复设置")}</Link></div>}
      {(view === "outline" || view === "timeline") && <section className="plan-window-bar" aria-label={t("观察跨度")}><div className="plan-segments"><button aria-pressed={horizon === "all"} onClick={() => setHorizon("all")}>{t("全部")}</button>{HORIZONS.map((item) => <button key={item.id} aria-pressed={horizon === item.id} onClick={() => setHorizon(item.id)}>{t(item.label)}</button>)}</div><span>{dateWindow.start} — {dateWindow.end}</span><p>{t("同一主本，不重复拆成五份任务")}</p></section>}
      <div className={`plan-content-grid${view === "focus" || view === "timeline" || view === "weekly" ? " plan-content-grid--wide" : ""}`}><div className="plan-primary-column">
        {(view === "outline" || view === "timeline") && <><div className="plan-scope-bar"><label>{t("计划范围")}<GlideSelect aria-label={t("计划范围")} value={scope} onChange={event => setScope(event.target.value)}><option value="goals">{t("当前计划")}</option>{(liveMaster ? foldersState.catalog.folders.map(folder => ({ id: folder.id, title: folder.name })) : goals).map(item => <option key={item.id} value={item.id}>{item.title}</option>)}</GlideSelect></label><label className="plan-archive-toggle"><input type="checkbox" checked={showArchivedReferences} onChange={event => {
          const checked = event.target.checked;
          setShowArchivedReferences(checked);
          try { localStorage.setItem(SHOW_ARCHIVED_REFERENCES_KEY, String(checked)); }
          catch { setActionError(t("参考显示偏好未能保存，当前选择仅保留在本次窗口。")); }
        }} />{t("显示归档参考")}</label><p>{t(showArchivedReferences ? "归档内容仅用于参考，不会恢复执行项目或打卡。" : "筛选只改变显示，不移动或删除原计划。")}</p></div><div className="plan-section-toolbar"><h2>{view === "outline" ? t("从目标到行动") : t("计划区间")}<span>{t("{count} 项参考行动", { count: nodes.filter(node => node.node_type !== "container").length })}</span></h2><label className="plan-search"><span className="sr-only">{t("搜索行动")}</span><input placeholder={t("搜索行动与说明")} value={search} onChange={(event) => setSearch(event.target.value)} /></label></div></>}
        {view === "focus" && <>
          {focusReferences.length > 0 && <section className="plan-section plan-focus-references"><header><h3>{t("本周计划参考")}</h3><span>{focusReferences.length}</span></header><ul>{focusReferences.map(node => <li key={node.id}><time>{shortDate(node.reference_date ?? node.planned_start ?? node.scheduled_date ?? node.deadline ?? node.planned_end)}</time><strong>{referenceTitle(node.title)}</strong></li>)}</ul></section>}
          <section className="plan-section plan-check-list"><header><h3>{t("今日完成情况")}</h3><span>{shortDate(today)}</span></header>{todayNodes.length ? todayNodes.map(node => <SpringCheck key={node.id} label={node.title} checked={node.status === "completed" || node.status === "skipped"} disabled={busy || !nativeAvailable || Boolean(node.metadata_warning)} onChange={(checked) => checkAction(node, checked)} />) : <div className="plan-quiet-empty"><p>{t("今天没有已排期项目。")}</p></div>}</section>
          <section className="plan-section plan-check-list"><header><h3>{t("未来 7 天完成情况")}</h3><span>{focusNodes.upcoming.length} {t(" 项")}</span></header>{focusNodes.upcoming.map(node => <SpringCheck key={node.id} label={node.title} checked={node.status === "completed" || node.status === "skipped"} disabled={busy || !nativeAvailable || Boolean(node.metadata_warning)} onChange={(checked) => checkAction(node, checked)} />)}{!focusNodes.upcoming.length && <p className="plan-helper">{t("这个窗口没有其他已排期项目。")}</p>}</section>
        </>}
        {view === "outline" && <Outline snapshot={{ ...snapshot, projects: scopedProjects, goals: scopedGoals }} nodes={includeNodeAncestors(nodes, snapshot.nodes).sort(comparePlanNodes)} folders={foldersState.catalog} ratings={ratings} sortByRating={sortByRating} onSortByRating={setSortByRating} onRate={(id, value) => { const next = { ...ratings, [id]: value }; setRatings(next); try { localStorage.setItem(PLAN_RATING_KEY, JSON.stringify(next)); } catch { setActionError(t("评分未能保存，当前选择仅保留在本次窗口。")); } }} onArchive={(id) => void run(async () => { await projectService.archive(id); await reload(); })} onEdit={showEditor} renderReferenceStatus={renderReferenceStatus} />}
        {view === "weekly" && <WeeklyReference snapshot={snapshot} today={today} />}
        {view === "timeline" && <><p className="plan-caption">{t("拖到日期区块；双击修改参考状态与日期。参考状态不改变实际进度。")}</p><PlanTimeline nodes={outlineNodes} window={dateWindow} busy={busy} pathFor={referencePath} statusFor={node => referenceStatuses[referenceEntityKey("node", node.id)] ?? "unseen"} onStatusChange={(node, status) => changeReferenceStatus("node", node.id, status)} onDateChange={moveReferenceDate} /></>}
        {view === "outline" && <div className="plan-bottom-actions"><button className="plan-button" onClick={() => showEditor({ kind: "project" })}>{t("新增项目")}</button><Link className="plan-link" to="/calendar">{t("查看日历和历史打卡")}</Link></div>}
      </div>{view === "outline" && <PlanFolderExplorer projects={scopedProjects} nodes={includeNodeAncestors(nodes, snapshot.nodes)} folders={foldersState.catalog} onSelectNode={id => { const row = Array.from(document.querySelectorAll<HTMLElement>("[data-plan-node]")).find(item => item.dataset.planNode === id); if (!row) return; let parent: HTMLElement | null = row; while (parent) { if (parent instanceof HTMLDetailsElement) parent.open = true; parent = parent.parentElement; } const detail = row.querySelector("details"); if (detail) detail.open = true; row.scrollIntoView?.({ block: "center" }); row.querySelector<HTMLElement>("summary")?.focus(); }} onNewFolder={(projectId, parentId) => showEditor({ kind: "node", projectId, parentId, nodeType: "container" })} onNewNote={(projectId, parentId) => showEditor({ kind: "node", projectId, parentId, note: true })} />}</div>
    </>}
    {snapshot && editor && <PlanEditor target={editor} snapshot={snapshot} today={today} busy={busy} onClose={() => setEditor(null)} onPreview={openPreview} />}
    {preview && <PlanDialog wide title={t("采用变更前确认")} onClose={() => !busy && setPreview(null)}><div className="plan-preview"><h3>{preview.summary}</h3><p className="plan-helper">{t("基线修订 ")}{preview.base_revision} {t(" · 当前修订 ")}{preview.current_revision}</p>{previewStale && <div className="plan-notice plan-notice--error">{t("主本已变化。这份计划已过期，请让 Athena 基于新快照修订，不会静默覆盖。")}</div>}{preview.already_applied && <div className="plan-notice">{t("已采用过此包；再次确认不会重复生成。")}</div>}{snapshot && <PlanCandidatePreview preview={preview} snapshot={snapshot} />}<ul className="plan-change-list">{preview.changes.map((change) => <li key={`${change.entity}-${change.id}`}><span>{t(ENTITY[change.entity] ?? change.entity)}</span><strong>{change.label}</strong><details className="plan-field-diff"><summary>{t("查看字段新旧值")}</summary><p>{t("变更前")}</p><pre aria-label={t("变更前")}>{JSON.stringify(change.before ?? null, null, 2)}</pre><p>{t("变更后")}</p><pre aria-label={t("变更后")}>{JSON.stringify(change.after ?? null, null, 2)}</pre></details></li>)}</ul>{preview.risks.length > 0 && <div className="plan-risk-list"><strong>{t("这些变更需要你注意")}</strong><ul>{preview.risks.map((risk) => <li key={risk}>{t(risk)}</li>)}</ul></div>}{preview.requires_confirmation && <label className="plan-confirm"><input type="checkbox" checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} /><span>{t("我已核对字段新旧值，确认目标、实际状态、硬截止或重要承诺变更")}</span></label>}{actionError && <p className="plan-inline-error" role="alert">{t(actionError)}</p>}<footer><button className="plan-button" disabled={busy} onClick={() => setPreview(null)}>{t("暂不采用")}</button><button className="plan-button plan-button--primary" onClick={acceptPreview} disabled={busy || previewStale || (preview.requires_confirmation && !confirmed)}>{busy ? t("正在保存…") : t("采用到主本")}</button></footer></div></PlanDialog>}
  </div>;
}

function planningNarrative(value = ""): string {
  return value
    .replace(/AI生成、待本人审核的初次导入候选；[^。；\n]*[。；]?/g, "")
    .replace(/待采用草案；项目active为数据库容器默认值，不代表本人已承诺。/g, "")
    .replace(/来源[：:][^。；\n]*[。；]?/g, "")
    .replace(/采用前先核[^。；\n]*[。；]?/g, "")
    .replace(/不保证录取、毕业、就业、收入或健康改善。/g, "")
    .trim();
}

function ActionRow({ node, snapshot, renderReferenceStatus }: { node: PlanNode; snapshot: PlanSnapshot; renderReferenceStatus: RenderReferenceStatus }) {
  const { t, locale } = useI18n();
  const project = snapshot.projects.find((item) => item.id === node.project_id);
  return <div className="plan-reference-item plan-reference-item--action" data-plan-node={node.id}><details className={`plan-action${node.reference_date || node.planned_start || node.scheduled_date || node.deadline ? " has-date" : ""}`}><summary><span className="plan-action-title"><strong>{referenceTitle(node.title)}</strong><small>{project?.name ?? t("未关联项目")}</small></span><span className="plan-action-meta"><span>{node.reference_date ? shortDate(node.reference_date) : appointmentLabel(node, locale) ?? (node.deadline ? t("截止 {value0}", { value0: String(shortDate(node.deadline)) }) : node.planned_end ? t("至 {value0}", { value0: String(shortDate(node.planned_end)) }) : node.planned_start ? shortDate(node.planned_start) : t("待排期"))}</span>{node.metadata_warning && <small className="plan-tag" title={t("行动元数据需要核对")}>{t("行动元数据需要核对")}</small>}</span><span className="plan-chevron" aria-hidden="true">⌄</span></summary><div className="plan-action-detail"><dl><div><dt>{t("判断依据")}</dt><dd>{planningNarrative(node.acceptance_criteria) || t("按当前日期、依赖和截止信息排序。")}</dd></div><div><dt>{t("下一步")}</dt><dd>{planningNarrative(node.description) || t("尚未写明下一步。")}</dd></div><div><dt>{t("计划区间")}</dt><dd>{appointmentLabel(node, locale) ?? `${node.planned_start || t("待定")} — ${node.planned_end || t("待定")}`}</dd></div></dl></div></details>{renderReferenceStatus("node", node.id, node.title)}</div>;
}

function Outline({ snapshot, nodes, folders, ratings, sortByRating, onSortByRating, onRate, onArchive, onEdit, renderReferenceStatus }: { snapshot: PlanSnapshot; nodes: PlanNode[]; folders: ProjectFolderCatalog; ratings: Record<string, number>; sortByRating: boolean; onSortByRating: (value: boolean) => void; onRate: (id: string, value: number) => void; onArchive: (id: string) => void; onEdit: (target: EditorTarget) => void; renderReferenceStatus: RenderReferenceStatus }) {
  const { t, locale } = useI18n();
  const root = useRef<HTMLElement>(null);
  const [collapsed, setCollapsed] = useState(false);
  const projects = snapshot.projects;
  const renderProject = (project: PlanProject, folderLabel?: string) => {
    const projectNodes = nodes.filter(node => node.project_id === project.id && node.node_type !== "container");
    const dates = projectNodes.flatMap(node => [node.planned_start, node.planned_end].filter((date): date is string => Boolean(date))).sort();
    const planWindow = dates.length ? `${dates[0]} — ${dates.at(-1)}` : t("待排期");
    const content = <div key={project.id} className="plan-reference-item plan-reference-item--project"><details className="plan-outline-project" open><summary><span className="plan-outline-line" /><strong>{project.name}</strong><small>{projectNodes.length}</small>{project.archived_at && <small>{t("已归档参考")}</small>}{folderLabel && <small>{folderLabel}</small>}</summary><div className="plan-outline-project-body"><details className="plan-outline-description"><summary>{t("项目说明")}</summary><p className="plan-outline-basis">{t("判断依据：")}{t("当前进度 {progress}%，{actions} 项未完成行动", { progress: project.current_progress, actions: projectNodes.filter(node => !["completed", "skipped"].includes(node.status)).length })}</p><p className="plan-outline-next"><strong>{t("下一步")}</strong>{planningNarrative(project.description) || t("项目下一步待补充")}</p><p className="plan-outline-range"><strong>{t("计划区间")}</strong>{planWindow}</p></details>{nodes.filter((node) => node.project_id === project.id && !node.parent_id).map((node) => renderNode(node, new Set()))}{!nodes.some((node) => node.project_id === project.id) && <p className="plan-helper">{t("该文件夹尚无行动")}</p>}</div></details><div className="plan-project-controls">{renderReferenceStatus("project", project.id, project.name)}<PeekRating value={ratings[project.id] ?? 0} onChange={(value) => onRate(project.id, value)} ariaLabel={t("{name}个人评分", { name: project.name })} /></div></div>;
    return project.archived_at ? content : <SwipeArchiveRow key={project.id} label={project.name} onArchive={() => { if (window.confirm(t("归档项目“{name}”？安排与历史记录会保留。", { name: project.name }))) onArchive(project.id); }}>{content}</SwipeArchiveRow>;
  };
  const renderNode = (node: PlanNode, visited: Set<string>): React.ReactNode => {
    if (visited.has(node.id)) return null;
    const next = new Set(visited).add(node.id);
    if (node.node_type !== "container") return <ActionRow key={node.id} node={node} snapshot={snapshot} renderReferenceStatus={renderReferenceStatus} />;
    return <div className="plan-reference-item plan-reference-item--container" key={node.id}><details className="plan-node-group" open><summary>{node.title}<span>{nodes.filter(item => item.parent_id === node.id).length}</span></summary>{nodes.filter((item) => item.parent_id === node.id).map((item) => renderNode(item, next))}</details>{renderReferenceStatus("node", node.id, node.title)}</div>;
  };
  const renderGoal = (goal: Goal, visited: Set<string>): React.ReactNode => {
    if (visited.has(goal.id)) return null;
    const next = new Set(visited).add(goal.id);
    const goalProjects = projects.filter(project => project.goal_id === goal.id);
    const remaining = nodes.filter(node => goalProjects.some(project => project.id === node.project_id) && node.node_type !== "container" && !["completed", "skipped"].includes(node.status)).length;
    return <div className="plan-reference-item plan-reference-item--goal" key={goal.id}><details className="plan-goal" open><summary><span className="plan-goal-marker" aria-hidden="true" /><strong>{goal.title}</strong></summary><div className="plan-goal-body"><details className="plan-outline-description"><summary>{t("目标说明")}</summary><p className="plan-outline-basis">{t("判断依据：")}{planningNarrative(goal.success_criteria) || t("{projects} 个项目，{actions} 项未完成行动", { projects: goalProjects.length, actions: remaining })}</p><p className="plan-outline-next"><strong>{t("下一步")}</strong>{planningNarrative(goal.description) || t("方向说明待补充")}</p><div className="plan-row-actions"><span className="plan-caption">{t("计划区间：")}{goal.planned_start || t("开始待定")} — {goal.planned_end || t("结束待定")}{goal.hard_deadline ? t(" · 硬截止 {value0}", { value0: String(goal.hard_deadline) }) : ""}</span><button className="plan-link" onClick={() => onEdit({ kind: "goal", value: goal })}>{t("编辑目标")}</button></div></details>{snapshot.goals.filter((child) => child.parent_id === goal.id && child.status !== "archived").map((child) => renderGoal(child, next))}</div></details>{renderReferenceStatus("goal", goal.id, goal.title)}</div>;
  };
  const sortProjects = (items: PlanProject[]) => items.slice().sort((a, b) => (ratings[b.id] ?? 0) - (ratings[a.id] ?? 0) || a.name.localeCompare(b.name));
  const folderFor = (project: PlanProject) => folders.folders.find(folder => folder.id === folders.projectFolderIds[project.id]);
  const folderName = (project: PlanProject) => folderFor(project)?.name ?? t("未放入文件夹");
  const folderGroups = new Map<string, { name: string; projects: PlanProject[] }>();
  projects.forEach(project => {
    const folder = folderFor(project);
    const id = folder?.id ?? "__unfiled__";
    const group = folderGroups.get(id) ?? { name: folder?.name ?? t("未放入文件夹"), projects: [] };
    group.projects.push(project);
    folderGroups.set(id, group);
  });
  const sortedFolderGroups = [...folderGroups.values()].sort((a, b) => a.name.localeCompare(b.name, locale));
  const goalIds = new Set(snapshot.goals.map(goal => goal.id));
  const rootGoals = snapshot.goals.filter(goal => !goal.parent_id || !goalIds.has(goal.parent_id));
  const goalRoots = rootGoals.length ? rootGoals : snapshot.goals;
  return <section className="plan-outline" ref={root}><div className="plan-outline-toolbar"><span>{t("共 {count} 项行动", { count: nodes.filter(node => node.node_type !== "container").length })} · </span><button className="plan-button" onClick={() => { root.current?.querySelectorAll<HTMLDetailsElement>(".plan-goal,.plan-outline-project,.plan-node-group").forEach(item => { item.open = collapsed; }); setCollapsed(!collapsed); }}>{t(collapsed ? "展开全部" : "折叠全部")}</button><span>{sortByRating ? t("个人星级排序") : t("按文件夹查看项目")}</span><button className="plan-button" aria-pressed={sortByRating} onClick={() => onSortByRating(!sortByRating)}>{sortByRating ? t("按文件夹查看") : t("按星级查看")}</button></div>{goalRoots.length > 0 && <section className="plan-goal-index"><h3>{t("方向")}</h3>{goalRoots.map(goal => renderGoal(goal, new Set()))}</section>}{sortByRating ? <section className="plan-rating-ranking" aria-label={t("按个人星级排序")}>{sortProjects(projects).map(project => renderProject(project, folderName(project)))}</section> : <>{sortedFolderGroups.map(({ name, projects: folderProjects }) => <section className="plan-folder-group" key={name}><h3>{name}</h3>{folderProjects.slice().sort((a, b) => a.name.localeCompare(b.name, locale)).map(project => renderProject(project))}</section>)}</>}{!projects.length && <div className="plan-empty"><h3>{t("还没有项目")}</h3><p>{t("先在目标大纲中保留一个项目，再为它安排下一步。")}</p></div>}</section>;
}

function SwipeArchiveRow({ label, onArchive, children }: { label: string; onArchive: () => void; children: ReactNode }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const drag = useRef<{ pointerId: number; x: number; y: number; moved: boolean } | null>(null);
  const skipClick = useRef(false);
  useEffect(() => {
    if (!open) return;
    const close = (event: PointerEvent) => { if (root.current && !root.current.contains(event.target as Node)) setOpen(false); };
    document.addEventListener("pointerdown", close, true);
    return () => document.removeEventListener("pointerdown", close, true);
  }, [open]);
  return <div ref={root} role="group" className="plan-swipe-row" data-open={open ? "true" : "false"} aria-label={label}
    onKeyDown={(event) => { if (event.key === "Escape") setOpen(false); }}
    onPointerDown={(event) => { if (event.button !== 0 || (event.target as HTMLElement).closest(".plan-project-controls")) return; drag.current = { pointerId: event.pointerId, x: event.clientX, y: event.clientY, moved: false }; try { event.currentTarget.setPointerCapture(event.pointerId); } catch { /* pointer capture is optional */ } }}
    onPointerMove={(event) => { const start = drag.current; if (!start || start.pointerId !== event.pointerId) return; const dx = event.clientX - start.x, dy = event.clientY - start.y; if (Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy)) { start.moved = true; event.preventDefault(); } }}
    onPointerUp={(event) => { const start = drag.current; if (!start || start.pointerId !== event.pointerId) return; drag.current = null; if (start.moved) { setOpen(start.x - event.clientX > 44); skipClick.current = true; setTimeout(() => { skipClick.current = false; }, 0); } }}
    onPointerCancel={() => { drag.current = null; }}
    onClickCapture={(event) => { if (skipClick.current) { event.preventDefault(); event.stopPropagation(); skipClick.current = false; } }}>
    <button type="button" className="plan-swipe-row__action" tabIndex={open ? 0 : -1} aria-label={t("归档项目 {name}", { name: label })} onClick={() => { setOpen(false); onArchive(); }}>{t("归档")}</button>
    <div className="plan-swipe-row__surface" data-open={open ? "true" : "false"}>{children}</div>
  </div>;
}
