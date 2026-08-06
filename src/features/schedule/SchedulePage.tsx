import { useMemo, useState } from "react";
import { ProjectForm } from "../projects/ProjectForm";
import { ProjectRail } from "../projects/ProjectRail";
import { ProjectHistory } from "../projects/ProjectHistory";
import type { Project } from "../projects/domain";
import { useProjects } from "../projects/useProjects";
import { useAnimationsEnabled } from "../settings/useAnimationsEnabled";
import { MonthCalendar } from "./calendar/MonthCalendar";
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

interface EditorState {
  project: Project;
  date: string;
  schedule?: ProjectSchedule;
  suggestedStartNodeIds?: string[];
}

export function SchedulePage() {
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
    if (!window.confirm(`将“${project.name}”全部工作树节点设为“未开始”，并把进度清零？历史安排会保留。`)) return;
    setActionError("");
    try {
      await scheduleService.resetProjectProgress(project.id);
      await Promise.all([workspace.reload(), projectsState.reload()]);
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
    <div className="schedule-page">
      <header className="workspace-header">
        <div>
          <span className="eyebrow">安排</span>
          <h1>把长期项目推进到每一天</h1>
          <p>为项目设置当日阶段目标，再用实际进度更新项目的真实状态。</p>
        </div>
        <div className="calendar-toolbar" aria-label="切换月份">
          <button className="icon-button" onClick={workspace.previousMonth} aria-label="上个月">‹</button>
          <button className="button button--ghost" onClick={workspace.currentMonth}>今天</button>
          <strong>{workspace.range.title}</strong>
          <button className="icon-button" onClick={workspace.nextMonth} aria-label="下个月">›</button>
        </div>
      </header>

      {(workspace.error || projectsState.error || foldersState.error || actionError) && (
        <div className="state-card state-card--error" role="alert">
          {workspace.error || projectsState.error || foldersState.error || actionError}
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
          onPointerDragStart={startDrag}
        />
        <div className="calendar-workspace">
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
          />
          <DaySchedulePanel
            date={workspace.selectedDate}
            schedules={selectedSchedules}
            onOpen={(schedule) => void openSchedule(schedule)}
          />
        </div>
      </div>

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
