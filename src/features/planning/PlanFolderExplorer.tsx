import { useEffect, useState } from "react";
import type { PlanNode, PlanProject } from "./types";
import { useI18n } from "../../shared/i18n";
import { WorkspaceIcon } from "../worktree/components/WorkspaceIcon";
import type { ProjectFolderCatalog } from "../worktree/types";

interface FolderContext { projectId: string; parentId: string | null }

interface Props {
  projects: PlanProject[];
  nodes: PlanNode[];
  folders: ProjectFolderCatalog;
  onNewFolder: (projectId: string, parentId: string | null) => void;
  onNewNote: (projectId: string, parentId: string | null) => void;
  onSelectNode?: (id: string) => void;
}

export function PlanFolderExplorer({ projects, nodes, folders: catalog, onNewFolder, onNewNote, onSelectNode }: Props) {
  const { t, locale } = useI18n();
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set());
  const [descending, setDescending] = useState(false);
  const [context, setContext] = useState<FolderContext>(() => ({ projectId: projects[0]?.id ?? "", parentId: null }));
  const canCreate = Boolean(context.projectId && projects.some(project => project.id === context.projectId && !project.archived_at));
  const groups = new Map<string, PlanProject[]>();
  projects.forEach(project => {
    const assigned = catalog.projectFolderIds[project.id];
    const folderId = assigned && catalog.folders.some(folder => folder.id === assigned) ? assigned : "__unfiled__";
    groups.set(folderId, [...(groups.get(folderId) ?? []), project]);
  });
  const categories = [
    ...catalog.folders.filter(folder => groups.has(folder.id)).map(folder => ({ id: folder.id, name: folder.name })),
    ...(groups.has("__unfiled__") ? [{ id: "__unfiled__", name: t("未放入文件夹") }] : [])
  ];
  const folders = [...categories.map(item => `category:${item.id}`), ...projects.map(project => project.id), ...nodes.filter(node => node.node_type === "container").map(node => node.id)];
  const allCollapsed = folders.length > 0 && folders.every(id => collapsed.has(id));

  useEffect(() => {
    if (!projects.some(project => project.id === context.projectId)) {
      setContext({ projectId: projects[0]?.id ?? "", parentId: null });
    }
  }, [context.projectId, projects]);

  const setOpen = (id: string, open: boolean) => setCollapsed(current => {
    if (open === !current.has(id)) return current;
    const next = new Set(current);
    if (open) next.delete(id); else next.add(id);
    return next;
  });
  const sort = <T extends { title?: string; name?: string }>(items: T[]) => items.slice().sort((a, b) => {
    const left = a.title ?? a.name ?? "";
    const right = b.title ?? b.name ?? "";
    return left.localeCompare(right, locale) * (descending ? -1 : 1);
  });

  const renderChildren = (projectId: string, parentId: string | null, visited: Set<string>): React.ReactNode => sort(
    nodes.filter(node => node.project_id === projectId && node.parent_id === parentId)
  ).map(node => {
    if (visited.has(node.id)) return null;
    if (node.node_type !== "container") return <button type="button" key={node.id} className="plan-file-note" onClick={() => { setContext({ projectId, parentId: node.parent_id }); onSelectNode?.(node.id); }}><WorkspaceIcon name="file" /><span>{node.title}</span></button>;
    const next = new Set(visited).add(node.id);
    return <details key={node.id} className="plan-file-folder plan-file-folder--nested" open={!collapsed.has(node.id)} onToggle={event => setOpen(node.id, event.currentTarget.open)}>
      <summary onClick={() => setContext({ projectId, parentId: node.id })}><WorkspaceIcon name="folder" /><span>{node.title}</span></summary>
      <div className="plan-file-children">{renderChildren(projectId, node.id, next)}</div>
    </details>;
  });

  return <aside className="plan-folder-explorer" aria-label={t("计划文件夹")}>
    <header className="plan-folder-explorer__header">
      <h2>{t("计划文件夹")}</h2>
      <div className="plan-folder-tools" role="toolbar" aria-label={t("文件夹工具")}>
        <button type="button" className="workspace-icon-button" disabled={!projects.length} aria-label={t(allCollapsed ? "展开所有文件夹" : "折叠所有文件夹")} title={t(allCollapsed ? "展开所有文件夹" : "折叠所有文件夹")} onClick={() => setCollapsed(allCollapsed ? new Set() : new Set(folders))}><WorkspaceIcon name={allCollapsed ? "expand-all" : "collapse-all"} /></button>
        <button type="button" className="workspace-icon-button" disabled={!projects.length} aria-label={t(descending ? "按名称升序" : "按名称降序")} title={t(descending ? "按名称升序" : "按名称降序")} onClick={() => setDescending(value => !value)}><WorkspaceIcon name={descending ? "sort-asc" : "sort-desc"} /></button>
        <button type="button" className="workspace-icon-button" disabled={!canCreate} aria-label={t("新建文件夹")} title={t("新建文件夹")} onClick={() => onNewFolder(context.projectId, context.parentId)}><WorkspaceIcon name="folder-plus" /></button>
        <button type="button" className="workspace-icon-button" disabled={!canCreate} aria-label={t("新建笔记")} title={t("新建笔记")} onClick={() => onNewNote(context.projectId, context.parentId)}><WorkspaceIcon name="file-plus" /></button>
      </div>
    </header>
    {!projects.length ? <p className="plan-folder-explorer__empty">{t("暂无计划文件夹")}</p> : <nav className="plan-file-tree" aria-label={t("当前计划文件")}>
      {categories.sort((a, b) => a.name.localeCompare(b.name, locale) * (descending ? -1 : 1)).map(category => <details key={category.id} className="plan-file-category" open={!collapsed.has(`category:${category.id}`)} onToggle={event => setOpen(`category:${category.id}`, event.currentTarget.open)}>
        <summary><WorkspaceIcon name="folder" /><span>{category.name}</span></summary>
        <div className="plan-file-children">{sort(groups.get(category.id) ?? []).map(project => <details key={project.id} className="plan-file-folder plan-file-project" open={!collapsed.has(project.id)} onToggle={event => setOpen(project.id, event.currentTarget.open)}>
          <summary onClick={() => setContext({ projectId: project.id, parentId: null })}><WorkspaceIcon name="folder" /><span>{project.name}</span></summary>
          <div className="plan-file-children">{renderChildren(project.id, null, new Set())}</div>
        </details>)}</div>
      </details>)}
    </nav>}
  </aside>;
}
