import { useEffect, useMemo, useState, type CSSProperties } from "react";
import type { Project } from "../../projects/domain";
import type { FolderTreeGraph, ProjectFolderCatalog } from "../types";
import { useFolderProjectPointerDrag } from "../useFolderProjectPointerDrag";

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
  onMoveProject
}: Props) {
  const [query, setQuery] = useState("");
  const [showArchivedHint, setShowArchivedHint] = useState(false);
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
    localStorage.setItem(COLLAPSED_FOLDERS_KEY, JSON.stringify([...collapsedFolderIds]));
  }, [collapsedFolderIds]);
  const normalizedQuery = query.trim().toLowerCase();
  const visible = useMemo(
    () => projects.filter((project) => project.name.toLowerCase().includes(normalizedQuery)),
    [normalizedQuery, projects]
  );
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
    <button
      key={`${prefix}-${project.id}`}
      className={`worktree-project-link ${project.id === selectedId ? "is-active" : ""}`}
      onPointerDown={(event) => startDrag(project, event)}
      onClick={() => {
        if (!consumeSuppressedClick()) onSelect(project.id);
      }}
    >
      <span
        className={`project-dot project-dot--${project.color}`}
        style={{ "--project-color": project.customColor } as CSSProperties}
      />
      <span>{project.name}<em>{project.recurrenceTrackingMode === "checkin" ? "打卡" : project.projectType === "recurring" ? "周期" : "长期"}</em></span>
      <small>{project.currentProgress}%</small>
    </button>
  );

  return (
    <aside className="worktree-sidebar" aria-label="工作树项目与文件夹">
      <div className="worktree-sidebar__sticky-header">
        <div className="worktree-sidebar__title">
          <div>
            <span className="eyebrow">工作树</span>
            <h2>项目</h2>
          </div>
          <div className="worktree-sidebar__create">
            <button className="button button--soft button--small" onClick={onCreateFolder}>＋ 文件夹</button>
            <button className="button button--primary button--small" onClick={onCreate}>＋ 项目</button>
          </div>
        </div>
        <label className="field">
          <span>搜索项目</span>
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="输入项目名称"
          />
        </label>
      </div>
      <section className="worktree-projects">
        <h3>项目文件夹</h3>
        {loading && <span>正在读取…</span>}
        {!loading && folders.folders.length === 0 && <span>还没有文件夹</span>}
        {folders.folders.map((folder) => {
          const graph = folderGraphs[folder.id];
          const collapsed = collapsedFolderIds.has(folder.id);
          const members = (graph?.orderedProjectIds ?? [])
            .map((id) => byId.get(id))
            .filter((project): project is Project => Boolean(project))
            .filter((project) => project.name.toLowerCase().includes(normalizedQuery));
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
                  aria-label={collapsed ? `展开 ${folder.name}` : `折叠 ${folder.name}`}
                  aria-expanded={!collapsed}
                  onClick={() => setCollapsedFolderIds((current) => {
                    const next = new Set(current);
                    if (next.has(folder.id)) next.delete(folder.id);
                    else next.add(folder.id);
                    return next;
                  })}
                >
                  {collapsed ? "▸" : "▾"}
                </button>
                <button onClick={() => onSelectFolder(folder.id)}>
                  <span>📁 {folder.name}</span>
                  <small>{folder.memberCount} 项 · {folder.totalProgress}%</small>
                </button>
                <button title="重命名文件夹" aria-label={`编辑 ${folder.name}`} onClick={() => onEditFolder(folder.id)}>✎</button>
                <button title="删除文件夹" aria-label={`删除 ${folder.name}`} onClick={() => onDeleteFolder(folder.id)}>×</button>
              </div>
              {!collapsed && members.map((project) => projectLink(project, folder.id))}
            </div>
          );
        })}
        <div
          className={`worktree-unclassified ${
            dragState.active && dragState.overFolderId === null ? "is-pointer-over" : ""
          }`}
          data-folder-drop-id="__unclassified__"
        >
          <h3>未归类项目</h3>
          {!loading && unclassified.length === 0 && <span>拖动项目到这里可移出文件夹</span>}
          {unclassified.map((project) => projectLink(project, "unclassified"))}
        </div>
        {favoriteProjectId && byId.has(favoriteProjectId) && (
          <button className="worktree-favorite-shortcut" onClick={() => onSelect(favoriteProjectId)}>
            ★ 打开收藏项目
          </button>
        )}
      </section>
      <button
        className="button button--ghost worktree-archive-link"
        onClick={() => setShowArchivedHint((value) => !value)}
      >
        归档项目
      </button>
      {showArchivedHint && <p className="rail-hint">归档项目隐藏后仍保留文件夹归属，恢复后会重新出现并参与进度。</p>}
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
