import { useI18n } from "../../shared/i18n";
import type { Project } from "./domain";
import { ProjectCard } from "./ProjectCard";
import { useEffect, useMemo, useState, type PointerEvent } from "react";
import type { FolderTreeGraph, ProjectFolderCatalog } from "../worktree/types";
import { Link } from "react-router-dom";
import { WorkspaceIcon } from "../worktree/components/WorkspaceIcon";

const COLLAPSED_SCHEDULE_FOLDERS_KEY = "schedule-collapsed-folder-ids";

interface ProjectRailProps {
  projects: Project[];
  folders: ProjectFolderCatalog;
  folderGraphs: Record<string, FolderTreeGraph>;
  loading: boolean;
  animationsEnabled: boolean;
  onCreate: () => void;
  onEdit: (project: Project) => void;
  onArrange: (project: Project) => void;
  onHistory: (project: Project) => void;
  onResetProgress: (project: Project) => void;
  onArchive: (project: Project) => void;
  onPointerDragStart: (project: Project, event: PointerEvent<HTMLElement>) => void;
}

export function ProjectRail({
  projects,
  folders,
  folderGraphs,
  loading,
  animationsEnabled,
  onCreate,
  onEdit,
  onArrange,
  onHistory,
  onResetProgress,
  onArchive,
  onPointerDragStart
}: ProjectRailProps) {
  const { t } = useI18n();
  const [query, setQuery] = useState("");
  const [collapsedFolderIds, setCollapsedFolderIds] = useState<Set<string>>(() => {
    try {
      const stored: unknown = JSON.parse(
        localStorage.getItem(COLLAPSED_SCHEDULE_FOLDERS_KEY) ?? "[]"
      );
      return new Set(
        Array.isArray(stored)
          ? stored.filter((id): id is string => typeof id === "string")
          : []
      );
    } catch {
      return new Set();
    }
  });
  useEffect(() => {
    localStorage.setItem(
      COLLAPSED_SCHEDULE_FOLDERS_KEY,
      JSON.stringify([...collapsedFolderIds])
    );
  }, [collapsedFolderIds]);
  const normalizedQuery = query.trim().toLowerCase();
  const visibleProjects = useMemo(
    () => projects.filter((project) => project.name.toLowerCase().includes(normalizedQuery)),
    [normalizedQuery, projects]
  );
  const visibleById = useMemo(
    () => new Map(visibleProjects.map((project) => [project.id, project])),
    [visibleProjects]
  );
  const unclassified = visibleProjects.filter((project) => !folders.projectFolderIds[project.id]);
  const renderProject = (project: Project) => (
    <ProjectCard
      key={project.id}
      project={project}
      animationsEnabled={animationsEnabled}
      onEdit={() => onEdit(project)}
      onArrange={() => onArrange(project)}
      onHistory={() => onHistory(project)}
      onResetProgress={() => onResetProgress(project)}
      onArchive={() => onArchive(project)}
      onPointerDragStart={(event) => onPointerDragStart(project, event)}
    />
  );
  return (
    <aside className="project-rail" aria-label={t("项目区")}>
      <header className="section-heading">
        <div>
          <span className="eyebrow">{t("项目区")}</span>
          <h2>{t("项目")}</h2>
        </div>
        <div className="project-rail__header-actions">
          <Link className="project-rail__folder-manager" to="/work-trees" aria-label={t("管理项目文件夹")} title={t("管理项目文件夹")}><WorkspaceIcon name="folder" /><span>{t("文件夹")}</span></Link>
          <button className="button button--primary button--small" onClick={onCreate}>{t("＋ 新建")}</button>
        </div>
      </header>
      <label className="field project-rail__search">
        <span>{t("搜索项目")}</span>
        <input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={t("输入项目名称")}
        />
      </label>
      <p className="rail-hint">{t("拖动项目卡片到日历日期，文件夹与工作树保持同步。")}</p>
      <div className="project-rail__list">
        {loading && <div className="state-card">{t("正在读取项目…")}</div>}
        {!loading && projects.length === 0 && (
          <div className="empty-card">
            <strong>{t("先创建一个长期项目")}</strong>
            <span>{t("项目会持续存在，日历里记录的是每天的阶段目标。")}</span>
          </div>
        )}
        {!loading && projects.length > 0 && visibleProjects.length === 0 && (
          <div className="empty-card"><strong>{t("没有匹配的项目")}</strong><span>{t("换个关键词试试。")}</span></div>
        )}
        {folders.folders.map((folder) => {
          const members = (folderGraphs[folder.id]?.orderedProjectIds ?? [])
            .map((id) => visibleById.get(id))
            .filter((project): project is Project => Boolean(project));
          if (normalizedQuery && members.length === 0) return null;
          const collapsed = collapsedFolderIds.has(folder.id) && !normalizedQuery;
          return (
            <section className="schedule-project-folder" key={folder.id}>
              <button
                className="schedule-project-folder__header"
                aria-expanded={!collapsed}
                onClick={() => setCollapsedFolderIds((current) => {
                  const next = new Set(current);
                  if (next.has(folder.id)) next.delete(folder.id);
                  else next.add(folder.id);
                  return next;
                })}
              >
                <span>{collapsed ? "▸" : "▾"} 📁 {folder.name}</span>
                <small>{folder.memberCount} {t(" 项 · ")}{folder.totalProgress}%</small>
              </button>
              {!collapsed && <div className="schedule-project-folder__projects">{members.map(renderProject)}</div>}
            </section>
          );
        })}
        {unclassified.length > 0 && (
          <section className="schedule-project-folder schedule-project-folder--unclassified">
            <div className="schedule-project-folder__header schedule-project-folder__header--static">
              <span>{t("未放入文件夹")}</span><small>{unclassified.length} {t(" 项")}</small>
            </div>
            <div className="schedule-project-folder__projects">{unclassified.map(renderProject)}</div>
          </section>
        )}
      </div>
    </aside>
  );
}
