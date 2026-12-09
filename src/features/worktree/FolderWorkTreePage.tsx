import { ReactFlowProvider, type Connection } from "@xyflow/react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { ProjectForm } from "../projects/ProjectForm";
import { useProjects } from "../projects/useProjects";
import { ProgressBar } from "../../shared/components/ProgressBar";
import { toErrorMessage } from "../../shared/errors";
import { useI18n } from "../../shared/i18n";
import { FolderForm } from "./components/FolderForm";
import { FolderTreeCanvas } from "./components/FolderTreeCanvas";
import { WorkTreeSidebar } from "./components/WorkTreeSidebar";
import { WorkspaceIcon } from "./components/WorkspaceIcon";
import { folderService } from "./folderService";
import type { FolderTreeGraph } from "./types";
import { useProjectFolders } from "./useProjectFolders";
import { folderAutoLayout } from "./utils/folderAutoLayout";
import "./worktree.css";

export function FolderWorkTreePage() {
  const { t } = useI18n();
  const { folderId } = useParams();
  const navigate = useNavigate();
  const projectsState = useProjects();
  const foldersState = useProjectFolders();
  const [storedGraph, setGraph] = useState<FolderTreeGraph | null>(null);
  const graph = storedGraph?.folder.id === folderId ? storedGraph : null;
  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(null);
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const [creatingProject, setCreatingProject] = useState(false);
  const [creatingFolder, setCreatingFolder] = useState(false);
  const [editingFolderId, setEditingFolderId] = useState<string | null>(null);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const [saveState, setSaveState] = useState<"saved" | "saving" | "failed">("saved");
  const [error, setError] = useState("");
  const [refreshFailed, setRefreshFailed] = useState(false);
  const scope = useRef({ folderId, pending: 0, overviewRequested: false });
  if (scope.current.folderId !== folderId) scope.current = { folderId, pending: 0, overviewRequested: false };
  const currentScope = scope.current;
  const alive = useRef(true);
  const operationId = useRef(0);
  const saveQueue = useRef<Promise<void>>(Promise.resolve());
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  const canAutoNavigate = () => alive.current && scope.current === currentScope && !currentScope.overviewRequested;
  const showOverview = () => {
    // A pending operation can finish before the lazy overview route mounts.
    currentScope.overviewRequested = true;
    void navigate("/work-trees");
  };

  useEffect(() => {
    if (scope.current.pending > 0) return;
    const next = folderId ? foldersState.graphs[folderId] : null;
    if (next) setGraph(structuredClone(next));
    else if (!foldersState.loading) setGraph(null);
  }, [folderId, foldersState.graphs, foldersState.loading]);

  useEffect(() => {
    setSelectedProjectId(null);
    setSelectedEdgeId(null);
    setInspectorOpen(false);
    setSaveState("saved");
    setError("");
    setRefreshFailed(false);
  }, [folderId]);

  const selectedNode = useMemo(() => graph?.nodes.find((node) => node.projectId === selectedProjectId) ?? null, [graph, selectedProjectId]);
  const selectedEdge = useMemo(() => graph?.edges.find((edge) => edge.id === selectedEdgeId) ?? null, [graph, selectedEdgeId]);
  const editingFolder = foldersState.catalog.folders.find((folder) => folder.id === editingFolderId);
  const locked = Boolean(graph?.folder.settings.locked);
  const home = graph?.folder.settings.homeViewport;
  const homeViewport = home && typeof home === "object" && "x" in home && "y" in home && "zoom" in home
    && [home.x, home.y, home.zoom].every((value) => typeof value === "number" && Number.isFinite(value))
    ? { x: Number(home.x), y: Number(home.y), zoom: Number(home.zoom) }
    : { x: 0, y: 0, zoom: 1 };

  const run = (action: () => Promise<void>, reload = true) => {
    const requestScope = scope.current;
    const current = () => alive.current && scope.current === requestScope;
    const sequence = ++operationId.current;
    const previous = graph;
    requestScope.pending += 1;
    setSaveState("saving");
    setError("");
    setRefreshFailed(false);
    const execute = async () => {
      let written = false;
      try {
        await action();
        written = true;
        if (reload && requestScope.folderId) {
          const next = await folderService.load(requestScope.folderId);
          if (current() && sequence === operationId.current) setGraph(next);
          if (current()) await foldersState.reload();
        }
        if (current() && sequence === operationId.current) setSaveState("saved");
      } catch (cause) {
        if (!current()) return;
        const message = toErrorMessage(cause);
        setError(message);
        setRefreshFailed(written);
        setSaveState(written ? "saved" : "failed");
        if (!written && sequence === operationId.current && requestScope.folderId) {
          // Read the accepted state back before rolling the canvas to a stale optimistic view.
          const accepted = await folderService.load(requestScope.folderId).catch(() => previous);
          if (current() && sequence === operationId.current) setGraph(accepted ? structuredClone(accepted) : null);
        }
      } finally {
        requestScope.pending -= 1;
      }
    };
    const next = saveQueue.current.then(execute, execute);
    saveQueue.current = next;
    return next;
  };

  const mayEditLayout = () => Boolean(graph) && !locked;
  const moveProject = (projectId: string, targetFolderId: string | null) => {
    const sourceFolderId = foldersState.catalog.projectFolderIds[projectId];
    if ((locked && (sourceFolderId === folderId || targetFolderId === folderId)) || foldersState.catalog.folders.some((folder) => (folder.id === sourceFolderId || folder.id === targetFolderId) && folder.settings.locked)) {
      setRefreshFailed(false);
      setError("请先解锁文件夹布局，再移动项目。");
      return;
    }
    void run(async () => { await folderService.moveProject(projectId, targetFolderId); });
  };
  const deleteFolder = (id: string) => {
    const folder = foldersState.catalog.folders.find((item) => item.id === id);
    if (!folder) return;
    if (folder.settings.locked || (id === folderId && locked)) { setRefreshFailed(false); setError("请先解锁文件夹布局，再删除文件夹。"); return; }
    if (!window.confirm(t("删除文件夹“{name}”？项目会移到未归类，项目和安排不会删除。", { name: folder.name }))) return;
    void run(async () => {
      await folderService.delete(id);
      if (id === folderId && canAutoNavigate()) void navigate("/work-trees", { replace: true });
      await foldersState.reload();
    }, false);
  };
  const loadError = foldersState.error || projectsState.error;
  const displayedError = error ? refreshFailed ? t("修改已保存，但重新读取失败：{message}", { message: t(error) }) : t(error) : loadError ? t(loadError) : "";
  const loading = foldersState.loading || projectsState.loading;
  const missing = !loading && !graph && !loadError;
  const retry = () => { setError(""); void Promise.all([foldersState.reload(), projectsState.reload()]); };

  return (
    <div className={`worktree-page worktree-page--folder ${!sidebarOpen ? "is-sidebar-collapsed" : ""} ${inspectorOpen && graph ? "has-inspector" : ""}`}>
      {sidebarOpen && <WorkTreeSidebar
        projects={projectsState.projects} folders={foldersState.catalog} folderGraphs={foldersState.graphs}
        selectedFolderId={folderId} loading={loading}
        onSelect={(id) => navigate(`/work-trees/${id}`)} onSelectFolder={(id) => navigate(`/work-trees/folders/${id}`)}
        onCreate={() => setCreatingProject(true)} onCreateFolder={() => setCreatingFolder(true)}
        onEditFolder={setEditingFolderId} onDeleteFolder={deleteFolder} onMoveProject={moveProject}
        onShowOverview={showOverview}
      />}
      <section className="worktree-main">
        <header className="worktree-header">
          <button className="workspace-icon-button" aria-label={t(sidebarOpen ? "收起项目库" : "展开项目库")} aria-expanded={sidebarOpen} onClick={() => setSidebarOpen((value) => !value)}><WorkspaceIcon name="panel" /></button>
          <div className="worktree-header__identity"><span className="eyebrow">{t("文件夹画布")}</span><h1>{graph?.folder.name ?? t("文件夹")}</h1></div>
          {graph && <div className="worktree-header__progress"><span>{t("{count} 个项目 · 等权平均", { count: graph.folder.memberCount })}</span><ProgressBar value={graph.folder.totalProgress} compact animated={false} /><small role="status">{t(saveState === "saved" ? "已保存" : saveState === "saving" ? "正在保存…" : "保存失败")}</small></div>}
          <div className="worktree-header__actions">
            {graph && <><button className="button button--ghost" title={t("编辑文件夹")} onClick={() => setEditingFolderId(graph.folder.id)}><WorkspaceIcon name="edit" /><span>{t("编辑文件夹")}</span></button><button className="workspace-icon-button" aria-label={t("文件夹详情")} aria-expanded={inspectorOpen} onClick={() => { setSelectedProjectId(null); setSelectedEdgeId(null); setInspectorOpen(true); }}><WorkspaceIcon name="info" /></button></>}
            <button className="button button--ghost" title={t("项目总览")} onClick={showOverview}><WorkspaceIcon name="grid" /><span>{t("项目总览")}</span></button>
          </div>
        </header>
        {displayedError && <div className="state-card state-card--error workspace-error" role="alert"><span>{displayedError}</span><button className="button button--soft" onClick={retry}>{t("重新读取")}</button></div>}
        {graph ? <div className="worktree-stage">
          {graph.nodes.length === 0 && <div className="folder-tree-empty"><WorkspaceIcon name="folder" /><strong>{t("这个文件夹还没有项目")}</strong><p>{t("在项目操作中选择这个文件夹，或将项目拖入左侧目录。")}</p></div>}
          <ReactFlowProvider><FolderTreeCanvas
            key={graph.folder.id} initialViewport={{ x: graph.folder.viewportX, y: graph.folder.viewportY, zoom: graph.folder.zoom }} homeViewport={homeViewport}
            locked={locked} nodes={graph.nodes} edges={graph.edges} selectedProjectId={selectedProjectId}
            onSelectProject={(id) => { setSelectedProjectId(id); setSelectedEdgeId(null); if (id) setInspectorOpen(true); }}
            onSelectEdge={(id) => { setSelectedEdgeId(id); setSelectedProjectId(null); if (id) setInspectorOpen(true); }}
            onOpenProject={(id) => navigate(`/work-trees/${id}`)}
            onMoveNode={(id, x, y) => {
              if (!mayEditLayout()) return Promise.resolve();
              setGraph({ ...graph, nodes: graph.nodes.map((node) => node.projectId === id ? { ...node, positionX: x, positionY: y } : node) });
              return run(() => folderService.moveNode(id, x, y));
            }}
            onResizeNode={(id, width, height) => mayEditLayout() ? run(() => folderService.resizeNode(id, width, height)) : Promise.resolve()}
            onConnect={(connection: Connection) => mayEditLayout() ? run(() => folderService.createEdge(graph, connection.source!, connection.target!).then(() => undefined)) : Promise.resolve()}
            onRemoveProject={(id) => mayEditLayout() ? run(() => folderService.moveProject(id, null)) : Promise.resolve()}
            onViewport={(x, y, zoom) => {
              setGraph({ ...graph, folder: { ...graph.folder, viewportX: x, viewportY: y, zoom } });
              return run(() => folderService.saveViewport(graph.folder.id, x, y, zoom), false);
            }}
            onAutoLayout={() => mayEditLayout() ? run(async () => {
              const positions = folderAutoLayout(graph.nodes, graph.edges);
              await folderService.moveNodes(graph.folder.id, graph.nodes.flatMap((node) => { const point = positions.get(node.projectId); return point ? [{ projectId: node.projectId, ...point }] : []; }));
            }) : Promise.resolve()}
            onLockChange={(nextLocked) => {
              const settings = { ...graph.folder.settings, locked: nextLocked };
              setGraph({ ...graph, folder: { ...graph.folder, settings } });
              return run(() => folderService.saveSettings(graph.folder.id, settings));
            }}
            onSetHome={(viewport) => {
              if (!mayEditLayout()) return Promise.resolve();
              const settings = { ...graph.folder.settings, homeViewport: viewport };
              setGraph({ ...graph, folder: { ...graph.folder, settings } });
              return run(() => folderService.saveSettings(graph.folder.id, settings));
            }}
          /></ReactFlowProvider>
        </div> : <div className="worktree-loading">{loading ? t("正在加载文件夹画布…") : missing ? <><h2>{t("文件夹不存在或已被删除。")}</h2><p>{t("项目和安排不会因此删除，请从项目总览重新选择。")}</p><button className="button button--soft" onClick={showOverview}>{t("返回项目总览")}</button></> : null}</div>}
      </section>
      {inspectorOpen && graph && <aside className="node-panel workspace-inspector" aria-label={t("文件夹详情")}>
        <button className="workspace-icon-button workspace-inspector__close" aria-label={t("关闭详情")} onClick={() => setInspectorOpen(false)}><WorkspaceIcon name="close" /></button>
        {selectedNode ? <><span className="eyebrow">{t("项目节点")}</span><h2>{selectedNode.name}</h2><p>{selectedNode.description || t("暂无项目说明。")}</p><dl className="project-card__facts"><div><dt>{t("状态")}</dt><dd>{t(selectedNode.status === "active" ? "进行中" : selectedNode.status === "paused" ? "已暂停" : "已完成")}</dd></div><div><dt>{t("当前进度")}</dt><dd>{selectedNode.currentProgress}%</dd></div></dl><div className="node-panel__actions"><button className="button button--primary" onClick={() => navigate(`/work-trees/${selectedNode.projectId}`)}>{t("打开项目画布")}</button><button className="button button--ghost" disabled={locked} onClick={() => moveProject(selectedNode.projectId, null)}>{t("移到未归类")}</button></div></>
          : selectedEdge ? <><span className="eyebrow">{t("先后关系")}</span><h2>{t("项目顺序连线")}</h2><p>{t("箭头表示源项目排在目标项目前面，只影响文件夹内部顺序。")}</p><button className="button button--danger-ghost" disabled={locked} onClick={() => { if (mayEditLayout()) void run(() => folderService.deleteEdge(selectedEdge.id, graph.folder.id)); }}>{t("删除连线")}</button></>
            : <><span className="eyebrow">{t("文件夹设置")}</span><h2>{graph.folder.name}</h2><p>{graph.folder.description || t("文件夹只组织项目画布，不会改变日历与安排。")}</p><h3>{t("项目顺序")}</h3><ol className="folder-order-list">{graph.orderedProjectIds.map((id) => <li key={id}><button onClick={() => navigate(`/work-trees/${id}`)}>{graph.nodes.find((node) => node.projectId === id)?.name ?? t("项目不可用")}</button></li>)}</ol></>}
      </aside>}
      {creatingProject && <ProjectForm onClose={() => setCreatingProject(false)} onSaved={projectsState.reload} />}
      {creatingFolder && <FolderForm onClose={() => setCreatingFolder(false)} onSaved={async (id) => {
        await foldersState.reload();
        if (canAutoNavigate()) void navigate(`/work-trees/folders/${id}`);
      }} />}
      {editingFolder && <FolderForm folder={editingFolder} onClose={() => setEditingFolderId(null)} onSaved={async () => { await foldersState.reload(); }} />}
    </div>
  );
}
