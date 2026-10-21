import { useI18n } from "../../shared/i18n";
import { useEffect, useRef, useState, type ChangeEvent } from "react";
import { Link } from "react-router-dom";
import { todayKey, weekRange, parseLocalDate } from "../../shared/dates";
import { toErrorMessage } from "../../shared/errors";
import { PlanDialog, PlanEditor, type EditorTarget } from "./PlanEditor";
import { planService } from "./planService";
import { readOperationFile } from "./operationFile";
import { PlanCandidatePreview } from "./PlanCandidatePreview";
import { PlanTimeline } from "./PlanTimeline";
import { WeeklyReference } from "./WeeklyReference";
import { usePlanWorkspace } from "./usePlanWorkspace";
import { appointmentLabel, comparePlanNodes, hasUnknownAppointmentDuration, capacitySummary, includeNodeAncestors, fixedMinutesInWeek, formatMinutes, HORIZONS, observationWindow, nodeInWindow, partitionFocusNodes, shortDate, type Horizon } from "./viewDomain";
import type { Goal, PackagePreview, PlanNode, PlanOperation, PlanProject, PlanSnapshot } from "./types";
import "./planning.css";

type View = "focus" | "outline" | "timeline" | "weekly";
const STATUS: Record<string, string> = { not_started: "未开始", in_progress: "进行中", completed: "已完成", blocked: "阻塞", skipped: "已跳过", draft: "草案", active: "进行中", achieved: "已达成", paused: "暂停", archived: "归档" };
const ENTITY: Record<string, string> = { goal: "目标", project: "项目", node: "行动", commitment: "周承诺", budget: "容量", constraint: "固定时段", evidence: "证据" };
const EVIDENCE_SOURCE: Record<string, string> = { manual: "手动记录", codex: "Codex 记录" };
const VIEW_COPY = { focus: ["今日 / 本周", "从眼前的一步，走向重要的事。"], outline: ["目标大纲", "方向、成果与行动，放在同一条线上。"], timeline: ["时间线", "看清先后，也给不确定性留出空间。"], weekly: ["每周作息参考", "七天时间安排作参考，具体打卡任务由你手动添加。"] };

export function PlanningPage({ view = "focus" }: { view?: View }) {
  const { t, locale } = useI18n();
  const { snapshot, catalog, loading, error, reload, readForPreview } = usePlanWorkspace();
  const importPending = useRef(false);
  const operationFile = useRef<HTMLInputElement>(null);
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const [horizon, setHorizon] = useState<Horizon>("7d");
  const [editor, setEditor] = useState<EditorTarget | null>(null);
  const [preview, setPreview] = useState<PackagePreview | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState("");
  const [notice, setNotice] = useState("");
  const [exchangeOpen, setExchangeOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [scope, setScope] = useState("goals");
  const today = todayKey();
  const window = observationWindow(today, horizon);
  const week = weekRange(parseLocalDate(today));
  const projects = snapshot?.projects.filter((item) => !item.archived_at) ?? [];
  const goals = snapshot?.goals.filter(item => item.status !== "archived") ?? [];
  const scopedGoalIds = new Set<string>();
  const visitGoal = (id: string) => {
    if (scopedGoalIds.has(id)) return;
    scopedGoalIds.add(id);
    goals.filter(goal => goal.parent_id === id).forEach(goal => visitGoal(goal.id));
  };
  if (scope !== "all" && scope !== "goals" && scope !== "unlinked") visitGoal(scope);
  const scopedGoals = scope === "unlinked" ? [] : scope === "all" || scope === "goals" ? goals : goals.filter(goal => scopedGoalIds.has(goal.id)).map(goal => goal.id === scope ? { ...goal, parent_id: null } : goal);
  const scopedProjects = projects.filter(project => scope === "all" || (scope === "goals" ? !goals.length || Boolean(project.goal_id) : scope === "unlinked" ? !project.goal_id : Boolean(project.goal_id && scopedGoalIds.has(project.goal_id))));
  const metadataWarningCount = snapshot?.nodes.filter((node) => node.metadata_warning).length ?? 0;
  const nodes = snapshot?.nodes.slice().sort(comparePlanNodes).filter((node) => scopedProjects.some((project) => project.id === node.project_id) && nodeInWindow(node, window) && `${node.title} ${node.description}`.toLocaleLowerCase().includes(search.toLocaleLowerCase())) ?? [];
  const activeNodes = nodes.filter((node) => node.node_type !== "container" && node.status !== "completed" && node.status !== "skipped");
  const focusNodes = partitionFocusNodes(nodes, today, window);
  const todayNodes = focusNodes.today;
  const weekCommitments = snapshot?.commitments.filter((item) => item.week_start === week.start && item.status !== "released") ?? [];
  const adopted = weekCommitments.filter((item) => item.status === "adopted");
  const fixed = fixedMinutesInWeek(snapshot?.constraints ?? [], week.start);
  const budget = snapshot?.budgets.find((item) => item.week_start === week.start);
  const committed = adopted.reduce((sum, item) => sum + (item.planned_minutes ?? 0), 0);
  const capacity = capacitySummary(budget?.capacity_minutes ?? null, fixed, 0, committed, adopted.some((item) => item.planned_minutes == null) || hasUnknownAppointmentDuration(snapshot?.nodes ?? [], week));
  const capacityLabel = capacity.status === "unverified" ? t("容量未核验") : capacity.status === "over" ? t("已超出容量") : t("承诺在容量内");
  const openPreview = async (summary: string, operations: PlanOperation[]) => {
    if (!snapshot) return;
    setBusy(true); setActionError("");
    try { setPreview(await planService.previewManual(snapshot, summary, operations)); setConfirmed(false); setEditor(null); } finally { setBusy(false); }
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
  const exportSnapshot = () => void run(async () => { const result = await planService.exportSnapshot(); setNotice(`反馈快照已更新：${String(result.path)}`); await reload(); });
  const release = (id: string) => void run(async () => { await openPreview(t("释放本周承诺"), [{ entity: "commitment", action: "upsert", id, data: { status: "released" } }]); });
  const showEditor = (target: EditorTarget) => { setActionError(""); setEditor(target); };
  const importOperations = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file || busy || importPending.current) return;
    importPending.current = true;
    setBusy(true); setActionError(""); setNotice(""); setPreview(null); setConfirmed(false);
    try {
      const operations = await readOperationFile(file);
      if (!mounted.current) return;
      const fresh = await readForPreview();
      if (!mounted.current) return;
      const candidate = await planService.previewManual(fresh, file.name, operations);
      if (mounted.current) setPreview(candidate);
    } catch (cause) {
      if (mounted.current) setActionError(toErrorMessage(cause));
    } finally {
      importPending.current = false;
      if (mounted.current) setBusy(false);
    }
  };
  return <div className="planning-page">
    <header className="plan-page-header"><div><p className="plan-date">{new Intl.DateTimeFormat(locale, { month: "long", day: "numeric", weekday: "long" }).format(parseLocalDate(today))}<span>{Intl.DateTimeFormat().resolvedOptions().timeZone}</span></p><h1>{t(VIEW_COPY[view][0])}</h1><p>{t(VIEW_COPY[view][1])}</p></div><div className="plan-header-actions"><button className="plan-button" disabled={loading || busy} onClick={() => void reload()}>{loading ? t("正在刷新…") : t("刷新")}</button>{view !== "weekly" && <button className="plan-button plan-button--primary" disabled={!snapshot || busy} onClick={() => showEditor({ kind: view === "focus" ? "node" : "goal" })}>{view === "focus" ? t("新增行动") : t("新增目标")}</button>}</div></header>
    {(error || actionError) && <div className="plan-notice plan-notice--error" role="alert">{t(actionError || error)}<button className="plan-link" disabled={busy} onClick={() => void reload()}>{t("重试读取")}</button></div>}
    {notice && <div className="plan-notice" role="status">{t(notice)}</div>}
    {!snapshot && loading && <div className="plan-loading" role="status"><div /><p>{t("正在读取本机计划主本…")}</p></div>}
    {!snapshot && !loading && <div className="plan-empty"><h2>{t("暂时无法读取计划")}</h2><p>{t("无法读取本机计划数据。请先查看上方错误并重新读取；此页面不会创建演示数据或覆盖现有项目。")}</p><p>{t("如需恢复备份，请打开设置中的“数据迁移与恢复”，核对数据包后再确认恢复；不要手动替换正在使用的数据库。")}</p><button className="plan-button" onClick={() => void reload()}>{t("重新读取")}</button><Link to="/calendar">{t("打开原日历")}</Link><Link to="/settings">{t("打开数据恢复设置")}</Link></div>}
    {snapshot && <>
      {view !== "weekly" && metadataWarningCount > 0 && <div className="plan-notice plan-notice--warning" role="status"><strong>{t("行动元数据需要核对")}</strong><span>{t("有 {count} 个旧行动的扩展信息无法解析；原始数据已保留。这些行动在计划编辑器中暂只读，固定开始时间待核；仍可记录投入与执行证据。", { count: metadataWarningCount })}</span><Link className="plan-link" to="/settings">{t("打开数据恢复设置")}</Link></div>}
      {view !== "weekly" && <section className="plan-window-bar" aria-label={t("观察跨度")}><div className="plan-segments">{HORIZONS.map((item) => <button key={item.id} aria-pressed={horizon === item.id} onClick={() => setHorizon(item.id)}>{t(item.label)}</button>)}</div><span>{window.start} — {window.end}</span><p>{t("同一主本，不重复拆成五份任务")}</p></section>}
      {(snapshot.snapshot_stale || catalog?.snapshot_stale) && <div className="plan-notice plan-notice--warning" role="status"><strong>{t("反馈快照已陈旧")}</strong><span>{t("平台事实已经保存，Athena 读取旧快照可能遗漏你的修改。")}</span><button className="plan-link" onClick={exportSnapshot} disabled={busy}>{t("重试导出")}</button></div>}
      <div className={`plan-content-grid${view === "timeline" || view === "weekly" ? " plan-content-grid--wide" : ""}`}><div className="plan-primary-column">
        {view !== "weekly" && <><div className="plan-scope-bar"><label>{t("计划范围")}<select aria-label={t("计划范围")} value={scope} onChange={event => setScope(event.target.value)}><option value="goals">{t("目标关联计划")}</option><option value="all">{t("所有项目")}</option><option value="unlinked">{t("未关联目标的旧项目")}</option>{goals.map(goal => <option key={goal.id} value={goal.id}>{goal.title}</option>)}</select></label><p>{t("筛选只改变显示，不移动或删除原计划。")}</p><Link className="plan-link" to="/weekly">{t("查看七天作息参考")}</Link></div>
<div className="plan-section-toolbar"><h2>{view === "focus" ? t("行动清单") : view === "outline" ? t("从目标到行动") : t("计划区间")}<span>{activeNodes.length} {t(" 项待推进")}</span></h2><label className="plan-search"><span className="sr-only">{t("搜索行动")}</span><input placeholder={t("搜索行动与说明")} value={search} onChange={(event) => setSearch(event.target.value)} /></label></div></>}
        {view === "focus" && <>
          <section className="plan-section"><header><h3>{t("今天与进行中的安排")}</h3><span>{shortDate(today)}</span></header>{todayNodes.length ? todayNodes.map(node => <ActionRow key={node.id} node={node} snapshot={snapshot} onEdit={showEditor} />) : <div className="plan-quiet-empty"><p>{t("今天没有明确安排的行动。")}</p><span>{t("待排期行动单独保留，不代表今天必须完成。")}</span></div>}</section>
          <section className="plan-section"><header><h3>{horizon === "7d" ? t("未来 7 天的已排期行动") : t("这个观察窗口的已排期行动")}</h3><span>{focusNodes.upcoming.length} {t(" 项")}</span></header>{focusNodes.upcoming.map(node => <ActionRow key={node.id} node={node} snapshot={snapshot} onEdit={showEditor} />)}{!focusNodes.upcoming.length && <p className="plan-helper">{t("这个窗口没有其他已排期行动。")}</p>}</section>
          <section className="plan-section plan-backlog" aria-label={t("待排期行动")}><details><summary><strong>{t("待排期行动")}</strong><span>{focusNodes.unscheduled.length} {t(" 项")}</span></summary><p className="plan-helper">{t("以下行动尚未排日期，不计入本周安排；展开后可按需选择。")}</p>{focusNodes.unscheduled.map(node => <ActionRow key={node.id} node={node} snapshot={snapshot} onEdit={showEditor} />)}</details></section>
        </>}
        {view === "outline" && <Outline snapshot={{ ...snapshot, projects: scopedProjects, goals: scopedGoals }} nodes={includeNodeAncestors(nodes, snapshot.nodes).sort(comparePlanNodes)} onEdit={showEditor} />}
        {view === "weekly" && <WeeklyReference snapshot={snapshot} today={today} />}
        {view === "timeline" && <PlanTimeline snapshot={snapshot} nodes={nodes} window={window} onEdit={showEditor} />}
        {view !== "weekly" && <div className="plan-bottom-actions"><button className="plan-button" onClick={() => showEditor({ kind: "goal" })}>{t("新增目标")}</button><button className="plan-button" onClick={() => showEditor({ kind: "project" })}>{t("新增项目")}</button><Link className="plan-link" to="/calendar">{t("查看日历和历史打卡")}</Link></div>}
      </div>{view !== "weekly" && <aside className="plan-context-column" aria-label={t("本周容量与计划交换")}>
        <section className="plan-capacity"><header><h2>{t("本周承诺")}</h2><button className="plan-link" onClick={() => showEditor({ kind: "budget" })}>{t("设置容量")}</button></header><p className="plan-caption">{week.start} — {week.end} {t(" · 周一开始")}</p><div className={`plan-capacity-status is-${capacity.status}`}><strong>{capacityLabel}</strong><span>{capacity.status === "unverified" ? t("补全容量和每项估时后再判断") : capacity.status === "over" ? t("需要减少 {value0}", { value0: String(formatMinutes(Math.abs(capacity.remainingMinutes!), locale)) }) : t("可用余量 {value0}", { value0: String(formatMinutes(capacity.remainingMinutes, locale)) })}</span></div><dl className="plan-capacity-facts"><div><dt>{t("可统筹总量")}</dt><dd>{budget?.capacity_minutes == null ? t("未填写") : formatMinutes(budget.capacity_minutes, locale)}</dd></div><div><dt>{t("固定时段（去重）")}</dt><dd>{formatMinutes(fixed, locale)}</dd></div><div><dt>{t("已采用承诺")}</dt><dd>{formatMinutes(committed, locale)}</dd></div></dl>{budget?.note && <p className="plan-helper">{budget.note}</p>}{hasUnknownAppointmentDuration(snapshot.nodes, week) && <p className="plan-helper" role="note">{t("本周有行动的时长或扩展时间信息待核，未推算固定时长；容量仍未核验。")}</p>}<p className="plan-caption">{t("估时是安排依据，不是实际完成记录。缓冲请在可统筹总量中预留。")}</p><div className="plan-commitments">{weekCommitments.length ? weekCommitments.map((item) => <div key={item.id}><p><strong>{snapshot.nodes.find((node) => node.id === item.node_id)?.title ?? t("关联行动不可用")}</strong><span>{item.status === "adopted" ? t("已采用") : t("提议")} · {formatMinutes(item.planned_minutes, locale)}</span></p><button className="plan-link" disabled={busy} onClick={() => release(item.id)}>{t("释放")}</button></div>) : <p className="plan-helper">{t("还没有采用本周承诺。展开行动可提议或采用。")}</p>}</div></section>
        <section className="plan-context-section"><header><h2>{t("固定时段")}</h2><button className="plan-link" onClick={() => showEditor({ kind: "constraint" })}>{t("添加")}</button></header>{snapshot.constraints.filter((item) => item.status === "active").map((item) => <button key={item.id} className="plan-constraint" onClick={() => showEditor({ kind: "constraint", value: item })}><span>{item.title}</span><small>{new Intl.DateTimeFormat(locale, { weekday: "short" }).format(new Date(2026, 0, item.day_of_week + 4))} · {clock(item.start_minute)}–{clock(item.end_minute)}</small></button>)}{!snapshot.constraints.some((item) => item.status === "active") && <p className="plan-helper">{t("尚未登记固定约束；不等同于这些时间空闲。")}</p>}</section>
        <section className="plan-context-section plan-exchange"><header><h2>{t("与 Athena 交换")}</h2><span className="plan-local-dot">{t("本机")}</span></header><p className="plan-helper">{t("先预览，再采用。你在平台的修改会进入反馈快照。")}</p><div className="plan-operation-import"><button className="plan-button" aria-describedby="operation-import-hint" disabled={busy} onClick={() => operationFile.current?.click()}>{t("预览候选操作文件")}</button><input ref={operationFile} className="sr-only" type="file" aria-hidden="true" tabIndex={-1} accept=".json,application/json" aria-label={t("预览候选操作文件")} aria-describedby="operation-import-hint" disabled={busy} onChange={(event) => void importOperations(event)} /><p id="operation-import-hint" className="plan-caption">{t("只接受操作数组，不是完整计划包。会以最新主本生成预览；没有历史基线，不代表已自动合并，请逐项核对旧值。不会自动采用。")}</p></div><div className="plan-package-list">{catalog?.packages.map((item) => <div className="plan-package" key={item.name}><strong>{item.summary || item.name}</strong>{!item.valid ? <p className="plan-inline-error">{item.error ? t(item.error) : t("计划包无效")}</p> : <button className="plan-link" disabled={busy} onClick={() => void run(async () => { setPreview(await planService.previewFile(item.name)); setConfirmed(false); })}>{t("预览计划包")}</button>}</div>)}{!catalog?.packages.length && <p className="plan-caption">{t("没有待采用的完整计划包")}</p>}</div><div className="plan-exchange-actions"><button className="plan-button" disabled={busy || !snapshot.exchange_directory} onClick={exportSnapshot}>{t("导出反馈")}</button><button className="plan-link" onClick={() => setExchangeOpen(true)}>{t("设置目录")}</button></div><p className="plan-caption plan-break">{snapshot.exchange_directory || t("尚未设置交换目录")}</p><p className="plan-revision">{t("主本修订 ")}{snapshot.revision} · {snapshot.master_id.slice(0, 8)}</p></section>
      </aside>}</div>
    </>}
    {snapshot && editor && <PlanEditor target={editor} snapshot={snapshot} today={today} busy={busy} onClose={() => setEditor(null)} onPreview={openPreview} />}
    {preview && <PlanDialog wide title={t("采用变更前确认")} onClose={() => !busy && setPreview(null)}><div className="plan-preview"><h3>{preview.summary}</h3><p className="plan-helper">{t("基线修订 ")}{preview.base_revision} {t(" · 当前修订 ")}{preview.current_revision}</p>{previewStale && <div className="plan-notice plan-notice--error">{t("主本已变化。这份计划已过期，请让 Athena 基于新快照修订，不会静默覆盖。")}</div>}{preview.already_applied && <div className="plan-notice">{t("已采用过此包；再次确认不会重复生成。")}</div>}{snapshot && <PlanCandidatePreview preview={preview} snapshot={snapshot} />}<ul className="plan-change-list">{preview.changes.map((change) => <li key={`${change.entity}-${change.id}`}><span>{t(ENTITY[change.entity] ?? change.entity)}</span><strong>{change.label}</strong><details className="plan-field-diff"><summary>{t("查看字段新旧值")}</summary><p>{t("变更前")}</p><pre aria-label={t("变更前")}>{JSON.stringify(change.before ?? null, null, 2)}</pre><p>{t("变更后")}</p><pre aria-label={t("变更后")}>{JSON.stringify(change.after ?? null, null, 2)}</pre></details></li>)}</ul>{preview.risks.length > 0 && <div className="plan-risk-list"><strong>{t("这些变更需要你注意")}</strong><ul>{preview.risks.map((risk) => <li key={risk}>{t(risk)}</li>)}</ul></div>}{preview.requires_confirmation && <label className="plan-confirm"><input type="checkbox" checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} /><span>{t("我已核对字段新旧值，确认目标、实际状态、硬截止或重要承诺变更")}</span></label>}{actionError && <p className="plan-inline-error" role="alert">{t(actionError)}</p>}<footer><button className="plan-button" disabled={busy} onClick={() => setPreview(null)}>{t("暂不采用")}</button><button className="plan-button plan-button--primary" onClick={acceptPreview} disabled={busy || previewStale || (preview.requires_confirmation && !confirmed)}>{busy ? t("正在保存…") : t("采用到主本")}</button></footer></div></PlanDialog>}
    {exchangeOpen && <PlanDialog title={t("本地交换目录")} onClose={() => setExchangeOpen(false)}><form className="plan-form" onSubmit={(event) => { event.preventDefault(); const directory = String(new FormData(event.currentTarget).get("directory") ?? "").trim(); void run(async () => { await planService.configureExchange(directory); setExchangeOpen(false); setNotice("交换目录已设置。"); await reload(); }); }}><p className="plan-helper">{t("指定你授权的绝对目录。Athena 只在此放入完整计划包，平台负责读取和保存业务主本。")}</p><label>{t("目录路径")}<input name="directory" required defaultValue={snapshot?.exchange_directory ?? ""} placeholder={t("完整本地目录路径")} /></label>{actionError && <p className="plan-inline-error" role="alert">{t(actionError)}</p>}<footer><button type="button" className="plan-button" onClick={() => setExchangeOpen(false)}>{t("取消")}</button><button className="plan-button plan-button--primary" disabled={busy}>{t("保存目录")}</button></footer></form></PlanDialog>}
  </div>;
}

function clock(value: number) { return `${String(Math.floor(value / 60)).padStart(2, "0")}:${String(value % 60).padStart(2, "0")}`; }

function ActionRow({ node, snapshot, onEdit }: { node: PlanNode; snapshot: PlanSnapshot; onEdit: (target: EditorTarget) => void }) {
  const { t, locale } = useI18n();
  const evidence = snapshot.evidence.filter((item) => item.node_id === node.id);
  const project = snapshot.projects.find((item) => item.id === node.project_id);
  const goal = snapshot.goals.find((item) => item.id === project?.goal_id);
  return <details className={`plan-action is-${node.status}`}><summary><span className="plan-status-mark" aria-hidden="true">{node.status === "completed" ? "✓" : node.status === "blocked" ? "!" : ""}</span><span className="plan-action-title"><strong>{node.title}</strong><small>{project?.name ?? t("未关联项目")}{goal ? ` / ${goal.title}` : ""}</small></span><span className="plan-action-meta"><span>{appointmentLabel(node, locale) ?? (node.deadline ? t("截止 {value0}", { value0: String(shortDate(node.deadline)) }) : node.planned_end ? t("至 {value0}", { value0: String(shortDate(node.planned_end)) }) : node.planned_start ? shortDate(node.planned_start) : t("待排期"))}</span><small>{formatMinutes(node.estimate_minutes, locale)}</small>{node.metadata_warning && <small className="plan-tag" title={t("行动元数据需要核对")}>{t("行动元数据需要核对")}</small>}</span><span className={`plan-tag is-${node.status}`}>{t(STATUS[node.status])}</span><span className="plan-chevron" aria-hidden="true">⌄</span></summary><div className="plan-action-detail"><dl><div><dt>{t("下一步 / 阻塞说明")}</dt><dd>{node.description || t("尚未写明下一步。")}</dd></div><div><dt>{t("验收条件")}</dt><dd>{node.acceptance_criteria || t("尚未定义；完成前需要确认。")}</dd></div><div><dt>{t("计划区间")}</dt><dd>{appointmentLabel(node, locale) ?? `${node.planned_start || t("待定")} — ${node.planned_end || t("待定")}`}</dd></div></dl><div className="plan-evidence"><h4>{t("执行证据 ")}<span>{evidence.length}</span></h4>{evidence.length ? evidence.map((item) => <div key={item.id}><span className="plan-tag">{item.verification === "accepted" ? t("已核实") : item.verification === "rejected" ? t("未通过") : t("待用户确认")}</span><p>{item.note}</p>{item.locator && <code>{item.locator}</code>}<small>{item.recorded_at?.slice(0, 10)} · {Object.hasOwn(EVIDENCE_SOURCE, item.source) ? t(EVIDENCE_SOURCE[item.source]) : item.source}</small></div>) : <p>{t("暂无证据。状态与验收分开记录。")}</p>}</div><div className="plan-row-actions"><button className="plan-button" onClick={() => onEdit({ kind: "node", value: node })}>{t("编辑行动")}</button><button className="plan-button" onClick={() => onEdit({ kind: "commitment", node })}>{t("安排本周投入")}</button><button className="plan-link" onClick={() => onEdit({ kind: "evidence", node })}>{t("追加证据")}</button><Link className="plan-link" to={`/work-trees/${node.project_id}`}>{t("打开画布")}</Link></div></div></details>;
}

function Outline({ snapshot, nodes, onEdit }: { snapshot: PlanSnapshot; nodes: PlanNode[]; onEdit: (target: EditorTarget) => void }) {
  const { t } = useI18n();
  const projects = snapshot.projects.filter((item) => !item.archived_at);
  const renderProject = (project: PlanProject) => <details className="plan-outline-project" key={project.id} open><summary><span className="plan-outline-line" /><strong>{project.name}</strong><small>{t(STATUS[project.status] ?? project.status)}</small></summary><div className="plan-outline-project-body"><p className="plan-helper">{project.description || t("项目成果尚未写明")}</p><div className="plan-row-actions"><button className="plan-link" onClick={() => onEdit({ kind: "project", value: project })}>{t("编辑项目")}</button><button className="plan-link" onClick={() => onEdit({ kind: "node", projectId: project.id })}>{t("新增行动 / 分组")}</button></div>{nodes.filter((node) => node.project_id === project.id && !node.parent_id).map((node) => renderNode(node, new Set()))}{!nodes.some((node) => node.project_id === project.id) && <p className="plan-helper">{t("这个窗口内暂无行动。")}</p>}</div></details>;
  const renderNode = (node: PlanNode, visited: Set<string>): React.ReactNode => {
    if (visited.has(node.id)) return null;
    const next = new Set(visited).add(node.id);
    if (node.node_type !== "container") return <ActionRow key={node.id} node={node} snapshot={snapshot} onEdit={onEdit} />;
    return <details className="plan-node-group" key={node.id} open><summary>{node.title}<span>{t("分组 · 不计进度")}</span></summary><button className="plan-link" onClick={() => onEdit({ kind: "node", value: node })}>{t("编辑分组")}</button>{nodes.filter((item) => item.parent_id === node.id).map((item) => renderNode(item, next))}</details>;
  };
  const renderGoal = (goal: Goal, visited: Set<string>): React.ReactNode => {
    if (visited.has(goal.id)) return null;
    const next = new Set(visited).add(goal.id);
    return <details className="plan-goal" key={goal.id} open><summary><span className="plan-goal-marker" aria-hidden="true" /><strong>{goal.title}</strong><span className="plan-tag">{t(STATUS[goal.status])}</span></summary><div className="plan-goal-body"><p>{goal.description || t("方向说明待补充")}</p><p className="plan-goal-outcome"><span>{t("成果如何验收")}</span>{goal.success_criteria || t("尚未定义验收条件")}</p><div className="plan-row-actions"><span className="plan-caption">{goal.planned_start || t("开始待定")} — {goal.planned_end || t("结束待定")}{goal.hard_deadline ? t(" · 硬截止 {value0}", { value0: String(goal.hard_deadline) }) : ""}</span><button className="plan-link" onClick={() => onEdit({ kind: "goal", value: goal })}>{t("编辑目标")}</button></div>{projects.filter((project) => project.goal_id === goal.id).map(renderProject)}{snapshot.goals.filter((child) => child.parent_id === goal.id && child.status !== "archived").map((child) => renderGoal(child, next))}</div></details>;
  };
  return <section className="plan-outline">{snapshot.goals.filter((goal) => !goal.parent_id && goal.status !== "archived").map((goal) => renderGoal(goal, new Set()))}{projects.some((project) => !project.goal_id) && <section className="plan-unlinked"><h3>{t("尚未关联目标的项目")}</h3><p className="plan-helper">{t("旧项目保留原样；按需关联，不强迫重录。")}</p>{projects.filter((project) => !project.goal_id).map(renderProject)}</section>}{!snapshot.goals.length && !projects.length && <div className="plan-empty"><h3>{t("先写下一个值得做的方向")}</h3><p>{t("目标描述成果，项目承接推进，行动记录下一步。无需为了五个跨度创建五套计划。")}</p><button className="plan-button" onClick={() => onEdit({ kind: "goal" })}>{t("新增第一个目标")}</button></div>}</section>;
}
