import { useCallback, useEffect, useId, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { Link, useLocation, useParams } from "react-router-dom";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { PeekRating } from "../../shared/components/PeekRating";
import { useI18n } from "../../shared/i18n";
import { toErrorMessage } from "../../shared/errors";
import { inclusiveLastDay, useTimelineDay } from "../timeline/timelineDates";
import { WorkspaceIcon } from "../worktree/components/WorkspaceIcon";
import { referenceService } from "./referenceService";
import type { ReferenceOutlineDocument, ReferenceProject, ReferenceResponse, ReferenceScheduleItem, ReferenceSchedulePackage, ReferenceStage, ReferenceTheme } from "./types";
import "./reference.css";

type View = "outline" | "timeline" | "focus";
type ReviewState = "unseen" | "reviewed" | "revisit";
type Mark = { review: ReviewState; rating: number };
type Marks = Record<string, Mark>;
interface OverviewState { search: string; showArchived: boolean; scrollY: number; restore: boolean }
const OVERVIEW_KEY = "scheduleos.reference-overview.v1";
const MARKS_KEY = "scheduleos.reference-marks.v1";
const COLORS = ["#347765", "#3f6d9d", "#b15c49", "#8a6742", "#825d83", "#477a80"];

const words = {
  zh: {
    outline: "目标大纲", timeline: "时间线", focus: "近期重点", search: "搜索大纲", archive: "显示归档", refresh: "刷新", loading: "正在读取大纲…", select: "选择大纲", chooseAgain: "更换大纲", noOutline: "尚未选择大纲", noResults: "没有匹配的主题", noTheme: "找不到这个主题", back: "返回目标大纲", viewOutline: "查看目标大纲", archived: "已归档", projects: "个项目", noProjects: "暂无项目", noStages: "暂无阶段", notes: "说明与来源", actions: "行动", review: "审阅标记", more: "更多操作", close: "关闭详情", reviewState: "审阅状态", unseen: "未审阅", reviewed: "已审阅", revisit: "需要再看", rating: "个人评分", marksError: "审阅标记未能保存，本次窗口内仍可查看。", stale: "排期尚未对齐新大纲", staleNoOutline: "无法核对大纲版本", noSchedule: "暂无参考排期", noScheduleItems: "暂无排期阶段", noFocus: "暂无近期重点", unscheduled: "时间未定", period: "时间", noMatch: "该主题没有符合筛选条件的项目。"
  },
  en: {
    outline: "Goal outline", timeline: "Timeline", focus: "Upcoming focus", search: "Search outline", archive: "Show archived", refresh: "Refresh", loading: "Reading outline…", select: "Choose outline", chooseAgain: "Change outline", noOutline: "No outline selected", noResults: "No matching topics", noTheme: "Topic not found", back: "Back to outline", viewOutline: "View goal outline", archived: "Archived", projects: "projects", noProjects: "No projects", noStages: "No stages", notes: "Notes and sources", actions: "Actions", review: "Review marks", more: "More actions", close: "Close details", reviewState: "Review status", unseen: "Not reviewed", reviewed: "Reviewed", revisit: "Revisit", rating: "Personal rating", marksError: "Review marks could not be saved; they remain available in this window.", stale: "The schedule has not been aligned with the new outline", staleNoOutline: "Could not compare the outline version", noSchedule: "No reference schedule", noScheduleItems: "No scheduled stages", noFocus: "No upcoming focus", unscheduled: "Unscheduled", period: "Time", noMatch: "No projects match the current filter."
  }
} as const;
type Labels = typeof words.zh | typeof words.en;

function readOverview(): OverviewState {
  try {
    const data: unknown = JSON.parse(sessionStorage.getItem(OVERVIEW_KEY) ?? "null");
    if (data && typeof data === "object" && !Array.isArray(data)) {
      const saved = data as Partial<OverviewState>;
      return { search: typeof saved.search === "string" ? saved.search : "", showArchived: saved.showArchived === true, scrollY: typeof saved.scrollY === "number" && Number.isFinite(saved.scrollY) ? saved.scrollY : 0, restore: saved.restore === true };
    }
  } catch { /* Session preferences are optional. */ }
  return { search: "", showArchived: false, scrollY: 0, restore: false };
}
function saveOverview(value: OverviewState) {
  try { sessionStorage.setItem(OVERVIEW_KEY, JSON.stringify(value)); } catch { /* Browsing remains available without storage. */ }
}
function readMarks(sourceId: string | null): Marks {
  if (!sourceId || !/^[a-f0-9]{64}$/.test(sourceId)) return {};
  try {
    const data: unknown = JSON.parse(localStorage.getItem(`${MARKS_KEY}.${sourceId}`) ?? "{}");
    if (!data || typeof data !== "object" || Array.isArray(data)) return {};
    return Object.fromEntries(Object.entries(data).flatMap(([key, value]) => {
      if (!value || typeof value !== "object" || Array.isArray(value)) return [];
      const item = value as Partial<Mark>;
      return ["unseen", "reviewed", "revisit"].includes(String(item.review)) && typeof item.rating === "number" && Number.isInteger(item.rating) && item.rating >= 0 && item.rating <= 5 ? [[key, item as Mark]] : [];
    }));
  } catch { return {}; }
}
function themeColor(theme: ReferenceTheme): CSSProperties {
  const hash = Array.from(theme.id).reduce((value, character) => ((value * 31) + character.charCodeAt(0)) >>> 0, 0);
  return { "--reference-color": /^#[0-9a-f]{6}$/i.test(theme.color ?? "") ? theme.color : COLORS[hash % COLORS.length] } as CSSProperties;
}
function searchable(value: string, query: string) { return value.toLocaleLowerCase().includes(query.toLocaleLowerCase()); }
function matchStage(stage: ReferenceStage, query: string) { return searchable([stage.title, stage.outcome, stage.time, stage.description, stage.content, ...stage.actions].join(" "), query); }
function matchProject(project: ReferenceProject, query: string, showArchived: boolean) { return searchable([project.title, project.outcome, project.time, project.description, project.content].join(" "), query) || project.stages.some(stage => (showArchived || !stage.archived) && matchStage(stage, query)); }
function matchTheme(theme: ReferenceTheme, query: string, showArchived: boolean) { return searchable([theme.title, theme.outcome, theme.time, theme.description, theme.content].join(" "), query) || theme.projects.some(project => (showArchived || !project.archived) && matchProject(project, query, showArchived)); }

function MarkdownText({ children }: { children: string }) {
  if (!children.trim()) return null;
  return <div className="reference-markdown"><ReactMarkdown remarkPlugins={[remarkGfm]} components={{
    a: ({ children, href }) => <span>{children}{href && <small> ({href})</small>}</span>,
    img: ({ alt }) => <span>{alt ?? ""}</span>
  }}>{children}</ReactMarkdown></div>;
}

function ReviewControls({ id, name, labels, marks, onMark, rating = false }: { id: string; name: string; labels: Labels; marks: Marks; onMark: (id: string, mark: Mark) => void; rating?: boolean }) {
  const mark = marks[id] ?? { review: "unseen", rating: 0 };
  return <div className="reference-review__body"><label>{labels.reviewState}<select aria-label={`${name} ${labels.reviewState}`} value={mark.review} onChange={event => onMark(id, { ...mark, review: event.target.value as ReviewState })}><option value="unseen">{labels.unseen}</option><option value="reviewed">{labels.reviewed}</option><option value="revisit">{labels.revisit}</option></select></label>{rating && <div><span>{labels.rating}</span><PeekRating value={mark.rating} ariaLabel={`${name} ${labels.rating}`} onChange={value => onMark(id, { ...mark, rating: value })} /></div>}</div>;
}

function MoreActions({ name, labels, onSelect, hasNotes, hasReview }: { name: string; labels: Labels; onSelect: (panel: "notes" | "review") => void; hasNotes: boolean; hasReview: boolean }) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  if (!hasNotes && !hasReview) return null;
  const select = (panel: "notes" | "review") => { onSelect(panel); setOpen(false); trigger.current?.focus(); };
  return <div className="reference-more" onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false); }} onKeyDown={event => { if (event.key === "Escape" && open) { setOpen(false); trigger.current?.focus(); } }}><button ref={trigger} type="button" className="reference-more__button" aria-label={`${name} ${labels.more}`} title={labels.more} aria-expanded={open} onClick={() => setOpen(value => !value)}><WorkspaceIcon name="more" /></button>{open && <div className="reference-more__menu" role="group" aria-label={`${name} ${labels.more}`}>{hasNotes && <button type="button" onClick={() => select("notes")}><WorkspaceIcon name="file" />{labels.notes}</button>}{hasReview && <button type="button" onClick={() => select("review")}><WorkspaceIcon name="star" />{labels.review}</button>}</div>}</div>;
}

function AuxiliaryPanel({ panel, name, labels, onClose, children }: { panel: "notes" | "review" | null; name: string; labels: Labels; onClose: () => void; children: ReactNode }) {
  if (!panel) return null;
  return <div className="reference-auxiliary"><div className="reference-auxiliary__header"><strong>{panel === "notes" ? labels.notes : labels.review}</strong><button type="button" className="reference-auxiliary__close" aria-label={`${name} ${labels.close}`} title={labels.close} onClick={onClose}><WorkspaceIcon name="close" /></button></div>{children}</div>;
}

function StageDetails({ stage, labels }: { stage: ReferenceStage; labels: Labels }) {
  return <div className="reference-stage__details">{stage.content ? <MarkdownText>{stage.content}</MarkdownText> : <>{stage.description && <MarkdownText>{stage.description}</MarkdownText>}{stage.actions.length > 0 && <div className="reference-actions"><strong>{labels.actions}</strong><ul>{stage.actions.map((action, index) => <li key={`${index}-${action}`}>{action}</li>)}</ul></div>}</>}</div>;
}

function StageRow({ stage, labels, query = "", prefix, time, marks, onMark }: { stage: ReferenceStage; labels: Labels; query?: string; prefix?: string; time?: string; marks?: Marks; onMark?: (id: string, mark: Mark) => void }) {
  const [expanded, setExpanded] = useState(Boolean(query && matchStage(stage, query)));
  const [panel, setPanel] = useState<"notes" | "review" | null>(null);
  const id = useId();
  const notes = stage.content || stage.description;
  const date = time ?? stage.time;
  return <div className="reference-stage" data-stage-id={stage.id}><div className="reference-stage__heading"><WorkspaceIcon name="file" className="reference-stage__icon" /><div className="reference-stage__main">{prefix && <span className="reference-stage__path">{prefix}</span>}<h3><button type="button" className="reference-stage__button" aria-expanded={expanded} aria-controls={id} onClick={() => setExpanded(!expanded)}><span>{stage.title}</span><WorkspaceIcon name="chevron" className="reference-stage__chevron" /></button></h3>{stage.outcome && <p className="reference-stage__outcome">{stage.outcome}</p>}<p className="reference-stage__time"><span>{labels.period}</span>{date || labels.unscheduled}{stage.archived && <small>{labels.archived}</small>}</p></div>{marks && onMark && <MoreActions name={stage.title} labels={labels} onSelect={setPanel} hasNotes={Boolean(notes)} hasReview />}</div><div id={id} className="reference-stage__expansion" data-open={expanded} aria-hidden={!expanded} inert={!expanded}><div><StageDetails stage={stage} labels={labels} /></div></div><AuxiliaryPanel panel={panel} name={stage.title} labels={labels} onClose={() => setPanel(null)}>{panel === "notes" ? <MarkdownText>{stage.content || stage.description}</MarkdownText> : marks && onMark ? <ReviewControls id={`stage:${stage.id}`} name={stage.title} labels={labels} marks={marks} onMark={onMark} /> : null}</AuxiliaryPanel></div>;
}

function ProjectSection({ project, labels, showArchived, query, marks, onMark }: { project: ReferenceProject; labels: Labels; showArchived: boolean; query: string; marks: Marks; onMark: (id: string, mark: Mark) => void }) {
  const stages = project.stages.filter(stage => showArchived || !stage.archived);
  const [panel, setPanel] = useState<"notes" | "review" | null>(null);
  return <section className="reference-project"><header><div className="reference-project__heading"><WorkspaceIcon name="folder" /><div><h2>{project.title}</h2>{project.archived && <span className="reference-archived">{labels.archived}</span>}{project.outcome && <p className="reference-project__outcome">{project.outcome}</p>}<p className="reference-project__time"><span>{labels.period}</span>{project.time || labels.unscheduled}</p></div></div><MoreActions name={project.title} labels={labels} onSelect={setPanel} hasNotes={Boolean(project.content || project.description)} hasReview /></header><AuxiliaryPanel panel={panel} name={project.title} labels={labels} onClose={() => setPanel(null)}>{panel === "notes" ? <MarkdownText>{project.content || project.description}</MarkdownText> : <ReviewControls id={`project:${project.id}`} name={project.title} labels={labels} marks={marks} onMark={onMark} rating />}</AuxiliaryPanel>
    {stages.length ? <div className="reference-stages">{stages.map(stage => <StageRow key={stage.id} stage={stage} labels={labels} query={query} marks={marks} onMark={onMark} />)}</div> : <p className="reference-muted">{labels.noStages}</p>}
  </section>;
}

function OutlineOverview({ document, labels, search, setSearch, showArchived, setShowArchived }: { document: ReferenceOutlineDocument; labels: Labels; search: string; setSearch: (value: string) => void; showArchived: boolean; setShowArchived: (value: boolean) => void }) {
  const themes = document.themes.filter(theme => (showArchived || !theme.archived) && matchTheme(theme, search.trim(), showArchived));
  return <><div className="reference-toolbar"><label className="reference-search"><span className="sr-only">{labels.search}</span><WorkspaceIcon name="search" /><input type="search" aria-label={labels.search} placeholder={labels.search} value={search} onChange={event => setSearch(event.target.value)} /></label><label className="reference-archive"><input type="checkbox" checked={showArchived} onChange={event => setShowArchived(event.target.checked)} />{labels.archive}</label></div>
    {themes.length ? <div className="reference-grid">{themes.map(theme => {
      const projects = theme.projects.filter(project => showArchived || !project.archived);
      return <Link viewTransition className="reference-theme-card" key={theme.id} style={themeColor(theme)} to={`/plan/${encodeURIComponent(theme.id)}`} state={{ query: search.trim() }} onClick={() => saveOverview({ search, showArchived, scrollY: window.scrollY, restore: true })}>
        <div className="reference-theme-card__heading"><h2>{theme.title}</h2><WorkspaceIcon name="arrow-up-right" /></div>
        {theme.archived && <span className="reference-archived">{labels.archived}</span>}
        {theme.outcome && <p className="reference-theme-card__outcome">{theme.outcome}</p>}
        {theme.time && <p className="reference-theme-card__time">{theme.time}</p>}
        <div className="reference-theme-card__projects"><strong>{projects.length} {labels.projects}</strong>{projects.length > 0 && <span>{projects.slice(0, 4).map(project => project.title).join(" / ")}{projects.length > 4 && " …"}</span>}</div>
      </Link>;
    })}</div> : <p className="reference-empty">{labels.noResults}</p>}
  </>;
}

function ThemeDetail({ theme, labels, showArchived, query, marks, onMark, onRefresh, loading }: { theme: ReferenceTheme; labels: Labels; showArchived: boolean; query: string; marks: Marks; onMark: (id: string, mark: Mark) => void; onRefresh: () => void; loading: boolean }) {
  const projects = theme.projects.filter(project => showArchived || !project.archived);
  const [panel, setPanel] = useState<"notes" | "review" | null>(null);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!query) return;
    const match = theme.projects.filter(project => showArchived || !project.archived).flatMap(project => project.stages).find(stage => (showArchived || !stage.archived) && matchStage(stage, query));
    if (!match) return;
    const frame = requestAnimationFrame(() => Array.from(root.current?.querySelectorAll<HTMLElement>("[data-stage-id]") ?? []).find(node => node.dataset.stageId === match.id)?.scrollIntoView?.({ block: "center" }));
    return () => cancelAnimationFrame(frame);
  }, [theme, query, showArchived]);
  return <div className="reference-detail" ref={root} style={themeColor(theme)}>
    <div className="reference-detail__top"><Link viewTransition className="reference-back" to="/plan"><WorkspaceIcon name="arrow-left" />{labels.back}</Link><button type="button" className="reference-button" disabled={loading} onClick={onRefresh}>{labels.refresh}</button></div>
    <header className="reference-detail__header"><div className="reference-detail__heading"><span className="reference-detail__icon"><WorkspaceIcon name="grid" /></span><div><h1>{theme.title}</h1>{theme.archived && <span className="reference-archived">{labels.archived}</span>}{theme.outcome && <p className="reference-detail__outcome">{theme.outcome}</p>}<p className="reference-detail__time"><span>{labels.period}</span>{theme.time || labels.unscheduled}</p></div></div><MoreActions name={theme.title} labels={labels} onSelect={setPanel} hasNotes={Boolean(theme.content || theme.description)} hasReview /></header>
    <AuxiliaryPanel panel={panel} name={theme.title} labels={labels} onClose={() => setPanel(null)}>{panel === "notes" ? <MarkdownText>{theme.content || theme.description}</MarkdownText> : <ReviewControls id={`theme:${theme.id}`} name={theme.title} labels={labels} marks={marks} onMark={onMark} />}</AuxiliaryPanel>
    {projects.length ? projects.map(project => <ProjectSection key={project.id} project={project} labels={labels} showArchived={showArchived} query={query} marks={marks} onMark={onMark} />) : <p className="reference-empty">{theme.projects.length ? labels.noMatch : labels.noProjects}</p>}
  </div>;
}

function resolveItem(schedule: ReferenceSchedulePackage, item: ReferenceScheduleItem) {
  const theme = schedule.outline.themes.find(value => value.id === item.theme_id);
  const project = theme?.projects.find(value => value.id === item.project_id);
  const stage = project?.stages.find(value => value.id === item.stage_id);
  return theme && project && stage ? { theme, project, stage } : null;
}
function dateRange(item: ReferenceScheduleItem) {
  return item.start && item.end && item.start !== item.end ? `${item.start} – ${item.end}` : item.start ?? item.end ?? "";
}
function ScheduleEmpty({ message, labels }: { message: string; labels: Labels }) {
  return <div className="reference-empty-state"><p>{message}</p><Link className="reference-empty-state__link" to="/plan">{labels.viewOutline}</Link></div>;
}
function ScheduleView({ schedule, view, labels }: { schedule: ReferenceSchedulePackage; view: "timeline" | "focus"; labels: Labels }) {
  const today = useTimelineDay(view === "focus");
  const byId = new Map(schedule.items.map(item => [item.id, item]));
  const items = view === "focus" ? schedule.focus.flatMap(id => byId.get(id) ? [byId.get(id)!] : []) : schedule.items.slice().sort((a, b) => (a.start ?? a.end ?? "9999").localeCompare(b.start ?? b.end ?? "9999"));
  const rows = items.flatMap(item => {
    const result = resolveItem(schedule, item);
    return result ? [{ item, ...result }] : [];
  });
  if (!rows.length) return <ScheduleEmpty message={view === "focus" ? labels.noFocus : labels.noScheduleItems} labels={labels} />;
  const entry = ({ item, theme, project, stage }: typeof rows[number]) => <div className="reference-schedule__entry" key={item.id} style={themeColor(theme)}><StageRow stage={stage} labels={labels} prefix={`${theme.title} / ${project.title}`} time={dateRange(item)} /></div>;
  if (view === "focus") {
    const current = rows.filter(({ item }) => {
      const lastDay = inclusiveLastDay(item.start, item.end);
      return lastDay === null || lastDay >= today;
    });
    return current.length ? <div className="reference-schedule reference-schedule--focus">{current.map(entry)}</div> : <ScheduleEmpty message={labels.noFocus} labels={labels} />;
  }

  const byDate = new Map<string, typeof rows>();
  for (const row of rows) {
    const key = row.item.start ?? row.item.end ?? labels.unscheduled;
    const group = byDate.get(key) ?? [];
    group.push(row);
    byDate.set(key, group);
  }
  return <div className="reference-schedule reference-schedule--timeline">
    {[...byDate].map(([date, group]) => <section className="reference-timeline-group" data-date={date} key={date}><h2>{date}</h2><div className="reference-timeline-group__items">{group.map(entry)}</div></section>)}
  </div>;
}

export function ReferencePage({ view }: { view: View }) {
  const { locale, t } = useI18n();
  const labels = locale === "en" ? words.en : words.zh;
  const { themeId } = useParams();
  const location = useLocation();
  const [overview] = useState(readOverview);
  const [search, setSearch] = useState(overview.search);
  const [showArchived, setShowArchived] = useState(overview.showArchived);
  const [document, setDocument] = useState<ReferenceOutlineDocument | null>(null);
  const [schedule, setSchedule] = useState<ReferenceSchedulePackage | null>(null);
  const [sourceId, setSourceId] = useState<string | null>(null);
  const [snapshotOnly, setSnapshotOnly] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [marks, setMarks] = useState<Marks>({});
  const sequence = useRef(0);
  const sourceIdRef = useRef<string | null>(null);
  const restored = useRef(false);
  const query = (location.state as { query?: string } | null)?.query ?? "";

  const apply = useCallback((result: ReferenceResponse) => {
    if (result.source_id !== sourceIdRef.current) setMarks(readMarks(result.source_id));
    sourceIdRef.current = result.source_id;
    setSourceId(result.source_id);
    setSnapshotOnly(result.snapshot_only === true);
    if (result.document) setDocument(result.document);
    if (result.schedule) setSchedule(result.schedule);
  }, []);
  const load = useCallback(async (refresh = false) => {
    const current = ++sequence.current;
    setLoading(true);
    try {
      const outline = await (refresh ? referenceService.refresh() : referenceService.read());
      if (current !== sequence.current) return;
      apply(outline);
      setError(outline.error ?? "");
      const calendar = view === "outline" ? null : await referenceService.readSchedule();
      if (current !== sequence.current) return;
      if (calendar) {
        // A successfully absent schedule must clear an older in-memory package.
        if (!calendar.error) setSchedule(calendar.schedule);
        else apply(calendar);
      }
      setError([outline.error, calendar?.error].filter(Boolean).join("\n"));
    } catch (cause) {
      if (current === sequence.current) setError(toErrorMessage(cause));
    } finally {
      if (current === sequence.current) setLoading(false);
    }
  }, [apply, view]);
  useEffect(() => { void load(); return () => { sequence.current += 1; }; }, [load]);
  useEffect(() => {
    if (view !== "outline" || themeId || !document || restored.current || !overview.restore) return;
    restored.current = true;
    saveOverview({ ...overview, restore: false });
    const frame = requestAnimationFrame(() => window.scrollTo({ top: overview.scrollY, behavior: "instant" }));
    return () => cancelAnimationFrame(frame);
  }, [document, overview, themeId, view]);
  useEffect(() => {
    if (view === "outline" && !themeId && (!overview.restore || restored.current)) saveOverview({ search, showArchived, scrollY: 0, restore: false });
  }, [document, overview.restore, search, showArchived, themeId, view]);

  const choose = async () => {
    const current = ++sequence.current;
    setLoading(true);
    try {
      const result = await referenceService.chooseAndBind();
      if (current !== sequence.current || !result) return;
      apply(result);
      setError(result.error ?? "");
      if (!result.error && result.document) setSchedule(null);
      if (!result.error && view !== "outline") {
        const calendar = await referenceService.readSchedule();
        if (current !== sequence.current) return;
        setSchedule(calendar.schedule);
        setError(calendar.error ?? "");
      }
    } catch (cause) { if (current === sequence.current) setError(toErrorMessage(cause)); }
    finally { if (current === sequence.current) setLoading(false); }
  };
  const updateMark = (id: string, mark: Mark) => {
    if (!sourceId) return;
    const next = { ...marks, [id]: mark };
    setMarks(next);
    try { localStorage.setItem(`${MARKS_KEY}.${sourceId}`, JSON.stringify(next)); }
    catch { setError(labels.marksError); }
  };
  const theme = themeId ? document?.themes.find(item => item.id === themeId) : undefined;
  const title = view === "outline" ? labels.outline : view === "timeline" ? labels.timeline : labels.focus;
  const stale = schedule && (!document || schedule.outline_version !== document.version);
  return <div className="reference-page">
    {!(view === "outline" && theme) && <header className="reference-header"><h1>{title}</h1><div className="reference-header__actions">{view === "timeline" && <Link className="reference-text-button" to="/master-timeline">{t("查看主本时间线")}</Link>}{document && <button type="button" className="reference-text-button" disabled={loading} onClick={() => void choose()}>{labels.chooseAgain}</button>}<button type="button" className="reference-button" disabled={loading} onClick={() => void load(true)}>{labels.refresh}</button></div></header>}
    {error && <div className="reference-alert" role="alert">{error}</div>}
    {snapshotOnly && <p className="reference-stale" role="status">{t("正在查看恢复的参考快照。重新选择原始大纲可继续实时刷新。")}</p>}
    {!document && loading && <p className="reference-empty" role="status">{labels.loading}</p>}
    {!document && !loading && <div className="reference-empty"><p>{labels.noOutline}</p><button type="button" className="reference-button" onClick={() => void choose()}>{labels.select}</button></div>}
    {view === "outline" && document && !themeId && <OutlineOverview document={document} labels={labels} search={search} setSearch={setSearch} showArchived={showArchived} setShowArchived={setShowArchived} />}
    {view === "outline" && document && themeId && (theme ? <ThemeDetail theme={theme} labels={labels} showArchived={showArchived} query={query} marks={marks} onMark={updateMark} onRefresh={() => void load(true)} loading={loading} /> : <div className="reference-empty"><p>{labels.noTheme}</p><Link to="/plan">{labels.back}</Link></div>)}
    {view !== "outline" && !loading && <>{stale && <div className="reference-stale" role="status">{document ? labels.stale : labels.staleNoOutline}</div>}{schedule ? <ScheduleView schedule={schedule} view={view} labels={labels} /> : document && <ScheduleEmpty message={labels.noSchedule} labels={labels} />}</>}
  </div>;
}
