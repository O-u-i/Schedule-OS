import { useI18n } from "../../shared/i18n";
import { useMemo, useState, type DragEvent as ReactDragEvent } from "react";
import { ProjectForm } from "../projects/ProjectForm";
import { ProjectRail } from "../projects/ProjectRail";
import { ProjectHistory } from "../projects/ProjectHistory";
import type { Project } from "../projects/domain";
import { useProjects } from "../projects/useProjects";
import { projectService } from "../projects/projectService";
import { useAnimationsEnabled } from "../settings/useAnimationsEnabled";
import { MonthCalendar } from "./calendar/MonthCalendar";
import { CalendarToolbar } from "./calendar/CalendarToolbar";
import { ArrangeDateDialog } from "./components/ArrangeDateDialog";
import { DaySchedulePanel } from "./components/DaySchedulePanel";
import { ProjectDragOverlay } from "./components/ProjectDragOverlay";
import { ScheduleEditor } from "./components/ScheduleEditor";
import type { ProjectSchedule } from "./domain";
import { scheduleService } from "./scheduleService";
import { useScheduleWorkspace } from "./useScheduleWorkspace";
import { toErrorMessage } from "../../shared/errors";
import { useProjectPointerDrag } from "./useProjectPointerDrag";
import { useProjectFolders } from "../worktree/useProjectFolders";
import { formatChineseDate } from "../../shared/dates";
import { RoutineAgendaPanel } from "../routine/RoutineAgendaPanel";
import { agendaService, type RoutineEvent } from "../routine/agendaService";
import { readAgendaDrag } from "../routine/agendaDrag";
import { AgendaEventEditor } from "../routine/AgendaEventEditor";
import { GlideSelect } from "../../shared/components/GlideSelect";
import "./calendar.css";

interface EditorState {
  project: Project;
  date: string;
  schedule?: ProjectSchedule;
  suggestedStartNodeIds?: string[];
}

export function SchedulePage() {
  const { t, locale } = useI18n();
  const projectsState = useProjects();
  const workspace = useScheduleWorkspace();
  const animationsEnabled = useAnimationsEnabled();
  const foldersState = useProjectFolders();
  const [editingProject, setEditingProject] = useState<Project | "new" | null>(null);
  const [arrangingProject, setArrangingProject] = useState<Project | null>(null);
  const [editor, setEditor] = useState<EditorState | null>(null);
  const [historyProject, setHistoryProject] = useState<Project | null>(null);
  const [actionError, setActionError] = useState("");
  const [dropPulseDate, setDropPulseDate] = useState("");
  const [quickProjectId, setQuickProjectId] = useState("");
  const [routineEvents, setRoutineEvents] = useState<RoutineEvent[]>([]);
  const [agendaDropDate, setAgendaDropDate] = useState("");
  const [editingAgenda, setEditingAgenda] = useState<RoutineEvent | null>(null);

  const dropAgendaOnCalendar = async (event: ReactDragEvent<HTMLDivElement>, date: string) => {
    const item = readAgendaDrag(event.dataTransfer);
    if (!item) return;
    event.preventDefault(); setAgendaDropDate(""); setActionError("");
    try { await agendaService.placeOnCalendarDate(item, date); }
    catch (cause) { setActionError(toErrorMessage(cause)); }
  };

  const selectedSchedules = useMemo(
    () => workspace.byDate.get(workspace.selectedDate) ?? [],
    [workspace.byDate, workspace.selectedDate]
  );

  const openForProjectDate = async (project: Project, date: string) => {
    setActionError("");
    try {
      const prepared = await scheduleService.prepareDrop(project.id, date);
      setEditor({
        project,
        date,
        schedule: prepared.schedule ?? undefined,
        suggestedStartNodeIds: prepared.startNodeIds
      });
    } catch (cause) {
      setActionError(toErrorMessage(cause));
    }
  };

  const onProjectDrop = (project: Project, date: string) => {
    workspace.setSelectedDate(date);
    setDropPulseDate(date);
    window.setTimeout(() => setDropPulseDate(""), animationsEnabled ? 520 : 0);
    window.setTimeout(
      () => void openForProjectDate(project, date),
      animationsEnabled ? 120 : 0
    );
  };

  const { dragState, startDrag } = useProjectPointerDrag(onProjectDrop);

  const resetProjectProgress = async (project: Project) => {
    if (!window.confirm(t("将“{value0}”全部工作树节点设为“未开始”，并把进度清零？历史安排会保留。", { value0: String(project.name) }))) return;
    setActionError("");
    try {
      await scheduleService.resetProjectProgress(project.id);
      await Promise.all([workspace.reload(), projectsState.reload()]);
    } catch (cause) {
      setActionError(toErrorMessage(cause));
    }
  };

  const archiveProject = async (project: Project) => {
    if (!window.confirm(t("归档项目“{name}”？安排与历史记录会保留。", { name: project.name }))) return;
    setActionError("");
    try {
      await projectService.archive(project.id);
      await Promise.all([workspace.reload(), projectsState.reload(), foldersState.reload()]);
    } catch (cause) {
      setActionError(toErrorMessage(cause));
    }
  };

  const openSchedule = async (schedule: ProjectSchedule) => {
    const project = projectsState.projects.find((item) => item.id === schedule.projectId);
    if (!project) return;
    setActionError("");
    try {
      const prepared = await scheduleService.prepareDrop(project.id, schedule.scheduledDate);
      setEditor({
        project,
        date: schedule.scheduledDate,
        schedule,
        suggestedStartNodeIds: prepared.startNodeIds
      });
    } catch (cause) {
      setActionError(toErrorMessage(cause));
    }
  };

  return (
    <div className="schedule-page schedule-page--calendar">
      <header className="workspace-header calendar-page-header">
        <div>
          <h1>{t("日历与打卡")}</h1>
          <p>{t("先安排目标，再记录当天的真实结果。")}</p>
        </div>
        <span className="calendar-page-header__hint">{t("计划与实际，分开记录")}</span>
      </header>

      {(workspace.error || projectsState.error || foldersState.error || actionError) && (
        <div className="state-card state-card--error" role="alert">
          {t(workspace.error || projectsState.error || foldersState.error || actionError)}
          <button className="button button--ghost" onClick={() => { setActionError(""); void Promise.all([workspace.reload(), projectsState.reload(), foldersState.reload()]); }}>{t("重新读取")}</button>
        </div>
      )}

      <div className="schedule-layout">
        <ProjectRail
          projects={projectsState.projects}
          folders={foldersState.catalog}
          folderGraphs={foldersState.graphs}
          loading={projectsState.loading || foldersState.loading}
          animationsEnabled={animationsEnabled}
          onCreate={() => setEditingProject("new")}
          onEdit={setEditingProject}
          onArrange={setArrangingProject}
          onHistory={setHistoryProject}
          onResetProgress={(project) => void resetProjectProgress(project)}
          onArchive={(project) => void archiveProject(project)}
          onPointerDragStart={startDrag}
        />
        <div className="calendar-workspace" aria-busy={workspace.loading}>
          <CalendarToolbar anchor={workspace.anchor} minYear={workspace.minYear} maxYear={workspace.maxYear} canPrevious={workspace.canPrevious} canNext={workspace.canNext}
            onSelectMonth={workspace.selectMonth} onPrevious={workspace.previousMonth} onNext={workspace.nextMonth} onToday={workspace.currentMonth} />
          <div className="calendar-workspace__status" role="status" aria-live="polite">
            {workspace.loading ? t("正在读取当前月…") : workspace.error ? t("当前月读取失败，请重试。") : workspace.schedules.some((item) => item.scheduledDate.startsWith(workspace.range.monthKey)) ? t("选择日期查看详情，选择安排进行编辑。") : t("本月还没有安排。选择日期，再从项目列表安排下一步。")}
          </div>
          <p className="calendar-mobile-hint">{t("窄屏可横向滚动月历；用方向键移动日期。")}</p>
          <MonthCalendar
            range={workspace.range}
            byDate={workspace.byDate}
            selectedDate={workspace.selectedDate}
            onSelectDate={workspace.setSelectedDate}
            onOpenSchedule={(schedule) => void openSchedule(schedule)}
            dragging={dragState.active}
            pointerOverDate={dragState.overDate}
            dropPulseDate={dropPulseDate}
            animated={animationsEnabled}
            routineEvents={routineEvents}
            onOpenRoutine={setEditingAgenda}
            agendaDropDate={agendaDropDate}
            onAgendaDragOver={setAgendaDropDate}
            onAgendaDragLeave={(date) => setAgendaDropDate(current => current === date ? "" : current)}
            onAgendaDrop={dropAgendaOnCalendar}
          />
          <div className="calendar-quick-arrange">
            <div><strong>{t("安排到选中日期")}</strong><span>{formatChineseDate(workspace.selectedDate, true, locale)}</span></div>
            <label><span className="sr-only">{t("选择要安排的项目")}</span><GlideSelect ariaLabel={t("选择要安排的项目")} value={quickProjectId} onChange={(event) => setQuickProjectId(event.target.value)} disabled={projectsState.loading || projectsState.projects.length === 0}>
              <option value="">{t("选择项目")}</option>
              {projectsState.projects.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}
            </GlideSelect></label>
            <button className="button button--primary" disabled={!projectsState.projects.some((project) => project.id === quickProjectId)} onClick={() => {
              const project = projectsState.projects.find((item) => item.id === quickProjectId);
              if (project) void openForProjectDate(project, workspace.selectedDate);
            }}>{t("添加或编辑安排")}</button>
            <p>{t("已有安排会直接打开，不会重复创建。也可以从项目列表选择“安排”。")}</p>
          </div>
          <DaySchedulePanel
            date={workspace.selectedDate}
            schedules={selectedSchedules}
            onOpen={(schedule) => void openSchedule(schedule)}
          />
        </div>
        <aside className="calendar-agenda-dock" id="calendar-routine-agenda" aria-label={t("临时日程与作息打卡")}>
          <RoutineAgendaPanel startDate={workspace.range.start} endDate={workspace.range.end} selectedDate={workspace.selectedDate} scope="day" onEventsChange={setRoutineEvents} showScheduledEvents={false} />
        </aside>
      </div>

      {editingAgenda && <AgendaEventEditor item={editingAgenda} date={workspace.selectedDate} onClose={() => setEditingAgenda(null)} />}
      {editingProject && (
        <ProjectForm
          project={editingProject === "new" ? undefined : editingProject}
          onClose={() => setEditingProject(null)}
          onSaved={projectsState.reload}
        />
      )}
      {arrangingProject && (
        <ArrangeDateDialog
          project={arrangingProject}
          initialDate={workspace.selectedDate}
          onClose={() => setArrangingProject(null)}
          onChoose={(date) => {
            const project = arrangingProject;
            setArrangingProject(null);
            workspace.setSelectedDate(date);
            void openForProjectDate(project, date);
          }}
        />
      )}
      {editor && (
        <ScheduleEditor
          project={editor.project}
          scheduledDate={editor.date}
          schedule={editor.schedule}
          suggestedStartNodeIds={editor.suggestedStartNodeIds}
          onClose={() => setEditor(null)}
          onSaved={async () => {
            await Promise.all([workspace.reload(), projectsState.reload()]);
          }}
        />
      )}
      {historyProject && (
        <ProjectHistory project={historyProject} onClose={() => setHistoryProject(null)} />
      )}
      <ProjectDragOverlay state={dragState} animated={animationsEnabled} />
    </div>
  );
}
