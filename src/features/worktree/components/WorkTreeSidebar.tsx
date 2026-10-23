import { useEffect, useId, useMemo, useState, type CSSProperties } from "react";
import { useI18n } from "../../../shared/i18n";
import { GlideSelect } from "../../../shared/components/GlideSelect";
import type { Project } from "../../projects/domain";
import type { FolderTreeGraph, ProjectFolderCatalog } from "../types";
import { useFolderProjectPointerDrag } from "../useFolderProjectPointerDrag";
import { WorkspaceIcon } from "./WorkspaceIcon";

const COLLAPSED_FOLDERS_KEY = "worktree-collapsed-folder-ids";

interface Props {
  projects: Project[];
  folders: ProjectFolderCatalog;
  folderGraphs: Record<string, FolderTreeGraph>;
  selectedId?: string;
  selectedFolderId?: string;
  favoriteProjectId?: string;
  loading: boolean;
  onSelect: (id: string) => void;
  onSelectFolder: (id: string) => void;
  onCreate: () => void;
  onCreateFolder: () => void;
  onEditFolder: (id: string) => void;
  onDeleteFolder: (id: string) => void;
  onMoveProject: (projectId: string, folderId: string | null) => void;
  onShowOverview?: () => void;
}

export function WorkTreeSidebar({
  projects,
  folders,
  folderGraphs,
  selectedId,
  selectedFolderId,
  favoriteProjectId,
  loading,
  onSelect,
  onSelectFolder,
  onCreate,
  onCreateFolder,
  onEditFolder,
  onDeleteFolder,
  onMoveProject,
  onShowOverview
}: Props) {
  const { t } = useI18n();
  const searchId = useId();
  const [query, setQuery] = useState("");
  const [compact, setCompact] = useState(() => {
    try { return localStorage.getItem("scheduleos.library-compact") === "true"; } catch { return false; }
  });
  const toggleCompact = () => {
    const next = !compact;
    setCompact(next);
    try { localStorage.setItem("scheduleos.library-compact", String(next)); } catch { /* The library can still be resized for this window. */ }
  };
  const [collapsedFolderIds, setCollapsedFolderIds] = useState<Set<string>>(
    () => {
      try {
        const stored: unknown = JSON.parse(localStorage.getItem(COLLAPSED_FOLDERS_KEY) ?? "[]");
        return new Set(Array.isArray(stored) ? stored.filter((id): id is string => typeof id === "string") : []);
      } catch {
        return new Set();
      }
    }
  );
  useEffect(() => {
    try {
      localStorage.setItem(COLLAPSED_FOLDERS_KEY, JSON.stringify([...collapsedFolderIds]));
    } catch {
      // Folder visibility remains usable when local preference storage is unavailable.
    }
  }, [collapsedFolderIds]);
  const normalizedQuery = query.trim().toLowerCase();
  const visible = useMemo(
    () => projects.filter((project) => {
      const folderName = folders.folders.find((folder) => folder.id === folders.projectFolderIds[project.id])?.name ?? "";
      return [project.name, project.description ?? "", folderName].some((value) => value.toLowerCase().includes(normalizedQuery));
    }),
    [normalizedQuery, projects, folders]
  );
  const visibleIds = new Set(visible.map((project) => project.id));
  const visibleFolders = folders.folders.filter((folder) => !normalizedQuery
    || folder.name.toLowerCase().includes(normalizedQuery)
    || visible.some((project) => folders.projectFolderIds[project.id] === folder.id));
  const byId = useMemo(
    () => new Map(projects.map((project) => [project.id, project])),
    [projects]
  );
  const unclassified = visible.filter((project) => !folders.projectFolderIds[project.id]);

  const moveProject = (projectId: string, folderId: string | null) => {
    const currentFolderId = folders.projectFolderIds[projectId] ?? null;
    if (projectId && currentFolderId !== folderId) onMoveProject(projectId, folderId);
  };
  const {
    dragState,
    startDrag,
    consumeSuppressedClick
  } = useFolderProjectPointerDrag(moveProject);
  const projectLink = (project: Project, prefix: string) => (
    <div className={`worktree-project-row ${project.id === selectedId ? "is-active" : ""}`} key={`${prefix}-${project.id}`}>
      <button
        className={`worktree-project-link ${project.id === selectedId ? "is-active" : ""}`}
        aria-current={project.id === selectedId ? "page" : undefined}
        onPointerDown={(event) => startDrag(project, event)}
        onClick={() => {
          if (!consumeSuppressedClick()) onSelect(project.id);
        }}
      >
        <span
          className={`project-dot project-dot--${project.color}`}
          style={{ "--project-color": project.customColor } as CSSProperties}
        />
        <span>{project.name}<em>{t(project.recurrenceTrackingMode === "checkin" ? "打卡" : project.projectType === "recurring" ? "周期" : "长期")}</em></span>
        <small>{project.currentProgress}%</small>
      </button>
      <details className="worktree-project-actions">
        <summary aria-label={t("{name} 的项目操作", { name: project.name })} title={t("项目操作")}><WorkspaceIcon name="more" /></summary>
        <label className="worktree-project-actions__field">
          <span>{t("移动到文件夹")}</span>
          <GlideSelect
            aria-label={t("移动 {name} 到文件夹", { name: project.name })}
            value={folders.projectFolderIds[project.id] ?? ""}
            disabled={loading}
            onChange={(event) => {
              moveProject(project.id, event.target.value || null);
              const details = event.currentTarget.closest("details");
              if (details) {
                details.open = false;
                details.querySelector("summary")?.focus();
              }
            }}
          >
            <option value="">{t("未归类")}</option>
            {folders.folders.map((folder) => <option key={folder.id} value={folder.id}>{folder.name}</option>)}
          </GlideSelect>
        </label>
      </details>
    </div>
  );

  return (
    <aside className={`worktree-sidebar${compact ? " is-compact" : ""}`} aria-label={t("工作树项目与文件夹")}>
      <button className="workspace-icon-button worktree-sidebar__toggle" onClick={toggleCompact} aria-label={t(compact ? "展开项目库" : "收窄项目库")} title={t(compact ? "展开项目库" : "收窄项目库")} aria-expanded={!compact}><WorkspaceIcon name="panel" /></button>
      <div className="worktree-sidebar__content" hidden={compact}>
      <div className="worktree-sidebar__sticky-header">
        <div className="worktree-sidebar__title">
          <div>
            <h2>{t("项目库")}</h2>
            <span className="worktree-sidebar__subtitle">{t("把工作整理成可推进的项目")}</span>
          </div>
          <div className="worktree-sidebar__create">
            <button className="button button--soft button--small" onClick={onCreateFolder}><WorkspaceIcon name="folder" />{t("文件夹")}</button>
            <button className="button button--primary button--small" onClick={onCreate}><WorkspaceIcon name="plus" />{t("新建项目")}</button>
          </div>
        </div>
        <div className="field worktree-search">
          <label htmlFor={searchId}>{t("搜索项目")}</label>
          <div className="worktree-search__control">
            <WorkspaceIcon name="search" />
            <input
              id={searchId}
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={t("名称、说明或文件夹")}
            />
            {query && <button type="button" aria-label={t("清除搜索")} onClick={() => setQuery("")}><WorkspaceIcon name="close" /></button>}
          </div>
        </div>
        <p className="worktree-search-status" role="status" aria-live="polite">
          {loading ? t("正在读取项目…") : normalizedQuery ? visible.length ? t("找到 {count} 个项目", { count: visible.length }) : t("没有找到匹配项目") : t("{count} 个项目", { count: projects.length })}
        </p>
        {onShowOverview && <button className="worktree-overview-link" onClick={onShowOverview}><WorkspaceIcon name="grid" />{t("项目总览")}</button>}
      </div>
      <section className="worktree-projects">
        {visibleFolders.length > 0 && <h3>{t("项目文件夹")}</h3>}
        {!loading && projects.length === 0 && !normalizedQuery && <p className="rail-hint">{t("从一个项目开始，再用文件夹整理不同方向。")}</p>}
        {normalizedQuery && visible.length === 0 && !loading && <p className="rail-hint">{t("试试其他关键词，或清除搜索查看全部项目。")}</p>}
        {visibleFolders.map((folder) => {
          const graph = folderGraphs[folder.id];
          const collapsed = !normalizedQuery && collapsedFolderIds.has(folder.id);
          const orderedIds = new Set(graph?.orderedProjectIds ?? []);
          const members = [
            ...(graph?.orderedProjectIds ?? [])
              .map((id) => byId.get(id))
              .filter((project): project is Project => Boolean(project)),
            ...projects.filter((project) => !orderedIds.has(project.id))
          ].filter((project) => folders.projectFolderIds[project.id] === folder.id && visibleIds.has(project.id));
          return (
            <div
              className={`worktree-folder ${
                dragState.active && dragState.overFolderId === folder.id ? "is-pointer-over" : ""
              }`}
              key={folder.id}
              data-folder-drop-id={folder.id}
            >
              <div className={`worktree-folder__row ${folder.id === selectedFolderId ? "is-active" : ""}`}>
                <button
                  className="worktree-folder__toggle"
                  aria-label={t(collapsed ? "展开 {name}" : "折叠 {name}", { name: folder.name })}
                  aria-expanded={!collapsed}
                  aria-controls={`folder-members-${folder.id}`}
                  disabled={Boolean(normalizedQuery)}
                  title={normalizedQuery ? t("搜索时自动展开匹配的文件夹") : undefined}
                  onClick={() => setCollapsedFolderIds((current) => {
                    const next = new Set(current);
                    if (next.has(folder.id)) next.delete(folder.id);
                    else next.add(folder.id);
                    return next;
                  })}
                >
                  <WorkspaceIcon name="chevron" className={collapsed ? "" : "is-expanded"} />
                </button>
                <button className="worktree-folder__open" aria-current={folder.id === selectedFolderId ? "page" : undefined} onClick={() => onSelectFolder(folder.id)}>
                  <span><WorkspaceIcon name="folder" />{folder.name}</span>
                  <small>{t("{count} 项 · {progress}%", { count: folder.memberCount, progress: folder.totalProgress })}</small>
                </button>
                <button title={t("编辑文件夹")} aria-label={t("编辑 {name}", { name: folder.name })} onClick={() => onEditFolder(folder.id)}><WorkspaceIcon name="edit" /></button>
                <button title={t("删除文件夹")} aria-label={t("删除 {name}", { name: folder.name })} onClick={() => onDeleteFolder(folder.id)}><WorkspaceIcon name="trash" /></button>
              </div>
              <div id={`folder-members-${folder.id}`} className="worktree-folder__members" hidden={collapsed}>
                {!collapsed && members.map((project) => projectLink(project, folder.id))}
              </div>
            </div>
          );
        })}
        {(!normalizedQuery || unclassified.length > 0) && <div
          className={`worktree-unclassified ${
            dragState.active && dragState.overFolderId === null ? "is-pointer-over" : ""
          }`}
          data-folder-drop-id="__unclassified__"
        >
          <h3>{t("未放入文件夹")}</h3>
          {!loading && unclassified.length === 0 && <span>{t("拖动到这里，或在项目操作中移出文件夹")}</span>}
          {unclassified.map((project) => projectLink(project, "unclassified"))}
        </div>}
        {favoriteProjectId && byId.has(favoriteProjectId) && (
          <button className="worktree-favorite-shortcut" onClick={() => onSelect(favoriteProjectId)}>
            <WorkspaceIcon name="star" />{t("打开收藏项目")}
          </button>
        )}
      </section>
      </div>
      {dragState.active && dragState.project && (
        <div
          className="folder-project-drag-preview"
          style={{ left: dragState.x + 12, top: dragState.y + 12 }}
          aria-hidden="true"
        >
          <span style={{ background: dragState.project.customColor }} />
          {dragState.project.name}
        </div>
      )}
    </aside>
  );
}
