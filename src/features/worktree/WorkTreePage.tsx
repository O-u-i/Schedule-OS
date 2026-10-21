import { useI18n } from "../../shared/i18n";
import { ReactFlowProvider, type Connection } from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useBlocker, useNavigate, useParams } from "react-router-dom";
import { ProjectForm } from "../projects/ProjectForm";
import type { Project } from "../projects/domain";
import { projectService } from "../projects/projectService";
import { useProjects } from "../projects/useProjects";
import { subscribeDataChanged } from "../../infrastructure/events/dataChangeBus";
import { ProgressBar } from "../../shared/components/ProgressBar";
import { toErrorMessage } from "../../shared/errors";
import { EdgeEditor } from "./components/EdgeEditor";
import { NodeDetailPanel } from "./components/NodeDetailPanel";
import { WorkTreeCanvas } from "./components/WorkTreeCanvas";
import { ProjectWorkspaceOverview } from "./components/ProjectWorkspaceOverview";
import { WorkspaceIcon } from "./components/WorkspaceIcon";
import "./worktree.css";
import { WorkTreeSidebar } from "./components/WorkTreeSidebar";
import { FolderForm } from "./components/FolderForm";
import { folderService } from "./folderService";
import { useHistory } from "./hooks/useHistory";
import { useProjectFolders } from "./useProjectFolders";
import type { EdgeRelation, WorkNodeDraft, WorkTreeGraph } from "./types";
import { autoLayout } from "./utils/autoLayout";
import { workTreeService } from "./workTreeService";
import { hasPlanningHistory, PLANNING_HISTORY_NOTICE } from "./utils/planningHistoryGuard";

function cloneGraph(graph: WorkTreeGraph): WorkTreeGraph {
  return structuredClone(graph);
}

export function WorkTreePage() {
  const { t } = useI18n();
  const { projectId } = useParams();
  const navigate = useNavigate();
  const projectsState = useProjects();
  const foldersState = useProjectFolders();
  const history = useHistory<WorkTreeGraph | null>(null);
  const resetHistory = history.reset;
  const [project, setProject] = useState<Project | null>(null);
  const [graph, setGraph] = useState<WorkTreeGraph | null>(null);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const [creatingProject, setCreatingProject] = useState(false);
  const [editingProject, setEditingProject] = useState(false);
  const [creatingFolder, setCreatingFolder] = useState(false);
  const [editingFolderId, setEditingFolderId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saveState, setSaveState] = useState<"saved" | "saving" | "failed">("saved");
  const saveQueue = useRef<Promise<void>>(Promise.resolve());
  const activeProject = useRef(projectId);
  const routeVersion = useRef(0);
  if (activeProject.current !== projectId) {
    activeProject.current = projectId;
    routeVersion.current++;
  }
  // A -> B -> A is a new editor session even though its project ID is the same.
  const currentVersion = routeVersion.current;
  const loadRequest = useRef(0);
  const mounted = useRef(true);
  const isCurrentRoute = useCallback((version: number) => mounted.current && routeVersion.current === version, []);
  const pendingWrites = useRef(0);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const dirtyRef = useRef(false);
  const onDirtyChange = useCallback((dirty: boolean) => { dirtyRef.current = dirty; }, []);
  const mayDiscard = useCallback(() => !dirtyRef.current || window.confirm(t("有未保存的修改，确定放弃并继续吗？")), [t]);
  const blocker = useBlocker(({ currentLocation, nextLocation }) => dirtyRef.current && currentLocation.pathname !== nextLocation.pathname);
  useEffect(() => {
    if (blocker.state !== "blocked") return;
    if (mayDiscard()) { dirtyRef.current = false; blocker.proceed(); }
    else blocker.reset();
  }, [blocker, mayDiscard]);
  const navigateSafely = (path: string) => navigate(path);
  const closeInspector = () => { if (mayDiscard()) { dirtyRef.current = false; setInspectorOpen(false); } };
  const select = (nodeId: string | null, edgeId: string | null) => {
    if (nodeId === selectedNodeId && edgeId === selectedEdgeId) return;
    if (!mayDiscard()) return;
    dirtyRef.current = false;
    setSelectedNodeId(nodeId); setSelectedEdgeId(edgeId);
    if (nodeId || edgeId) setInspectorOpen(true);
  };
  const selectNode = (id: string | null) => select(id, null);
  const selectEdge = (id: string | null) => select(null, id);
  useEffect(() => {
    mounted.current = true;
    const warn = (event: BeforeUnloadEvent) => { if (dirtyRef.current) { event.preventDefault(); event.returnValue = ""; } };
    window.addEventListener("beforeunload", warn);
    return () => { mounted.current = false; window.removeEventListener("beforeunload", warn); };
  }, []);
  const editingFolder = foldersState.catalog.folders.find((folder) => folder.id === editingFolderId);

  const moveProjectToFolder = async (id: string, folderId: string | null) => {
    try {
      await folderService.moveProject(id, folderId);
      await foldersState.reload();
    } catch (cause) {
      setError(toErrorMessage(cause));
    }
  };

  const deleteFolder = async (id: string) => {
    const folder = foldersState.catalog.folders.find((item) => item.id === id);
    if (!folder || !window.confirm(t("删除文件夹“{name}”？内部项目会移到未归类，项目和安排不会删除。", { name: folder.name }))) return;
    try {
      await folderService.delete(id);
      await foldersState.reload();
    } catch (cause) {
      setError(toErrorMessage(cause));
    }
  };

  const sidebarProps = {
    projects: projectsState.projects,
    folders: foldersState.catalog,
    folderGraphs: foldersState.graphs,
    loading: projectsState.loading || foldersState.loading,
    onSelect: (id: string) => navigateSafely(`/work-trees/${id}`),
    onSelectFolder: (id: string) => navigateSafely(`/work-trees/folders/${id}`),
    onShowOverview: () => navigateSafely("/work-trees"),
    onCreate: () => setCreatingProject(true),
    onCreateFolder: () => setCreatingFolder(true),
    onEditFolder: (id: string) => setEditingFolderId(id),
    onDeleteFolder: (id: string) => void deleteFolder(id),
    onMoveProject: (id: string, folderId: string | null) => void moveProjectToFolder(id, folderId)
  };

  const enqueueSave = useCallback((action: () => Promise<void>) => {
    const run = saveQueue.current.then(action, action);
    saveQueue.current = run.catch(() => undefined);
    return run;
  }, []);

  const load = useCallback(async (
    id: string,
    clearHistory = false,
    showLoading = true
  ) => {
    if (!mounted.current || activeProject.current !== id) return null;
    const version = routeVersion.current;
    const request = ++loadRequest.current;
    const current = () => isCurrentRoute(version) && request === loadRequest.current;
    if (showLoading) setLoading(true);
    setError("");
    try {
      const result = await workTreeService.load(id);
      if (!current()) return null;
      setProject(result.project);
      setGraph(result.graph);
      if (clearHistory) resetHistory(cloneGraph(result.graph));
      return result.graph;
    } catch (cause) {
      if (current()) setError(toErrorMessage(cause));
      return null;
    } finally {
      if (showLoading && current()) setLoading(false);
    }
  }, [isCurrentRoute, resetHistory]);

  useEffect(() => {
    setSelectedNodeId(null);
    setSelectedEdgeId(null);
    setProject(null); setGraph(null); setError(""); setBusy(false); setSaveState("saved");
    setInspectorOpen(false); dirtyRef.current = false;
    if (projectId) void load(projectId, true);
    else {
      setProject(null);
      setGraph(null);
    }
  }, [load, projectId]);

  useEffect(() => {
    let disposed = false;
    let cleanup: () => void = () => undefined;
    void subscribeDataChanged((payload) => {
      if (disposed || pendingWrites.current > 0 || activeProject.current !== projectId) return;
      if (projectId && (payload.entity === "project" || payload.entity === "progress")) {
        void projectService.get(projectId).then((value) => {
          if (!disposed && activeProject.current === projectId && value) setProject(value);
        }).catch((cause) => { if (!disposed) setError(toErrorMessage(cause)); });
      }
      if (projectId && payload.entity === "worktree") void load(projectId, false, false);
    }).then((value) => { if (disposed) value(); else cleanup = value; })
      .catch((cause) => { if (!disposed) setError(toErrorMessage(cause)); });
    return () => { disposed = true; cleanup(); };
  }, [load, projectId]);

  const persist = async (action: () => Promise<void>, propagate = false) => {
    if (!projectId || !graph || !isCurrentRoute(currentVersion)) return;
    const id = projectId;
    pendingWrites.current++;
    setBusy(true); setSaveState("saving"); setError("");
    try {
      await enqueueSave(action);
      if (!isCurrentRoute(currentVersion)) return;
      const next = await load(id, false, false);
      if (!isCurrentRoute(currentVersion)) return;
      if (!next) throw new Error(t("数据已写入，但刷新失败。请重新读取工作树后继续。"));
      history.push(cloneGraph(next));
      setSaveState("saved");
    } catch (cause) {
      if (isCurrentRoute(currentVersion)) { setSaveState("failed"); setError(toErrorMessage(cause)); }
      if (propagate) throw cause;
    } finally {
      pendingWrites.current--;
      if (isCurrentRoute(currentVersion)) setBusy(pendingWrites.current > 0);
    }
  };

  const moveNode = async (id: string, x: number, y: number) => {
    if (!graph || graph.tree.settings.locked || busy) return;
    // Persist before refresh; a rejected write must not roll an old graph over a newer project.
    await persist(() => workTreeService.moveNode(id, x, y));
  };

  const saveViewport = (x: number, y: number, zoom: number) => {
    if (!graph || !isCurrentRoute(currentVersion)) return Promise.resolve();
    const treeId = graph.tree.id;
    setGraph((current) => current?.tree.id === treeId
      ? { ...current, tree: { ...current.tree, viewportX: x, viewportY: y, zoom } } : current);
    return enqueueSave(() => workTreeService.saveViewport(treeId, x, y, zoom))
      .catch((cause) => { if (isCurrentRoute(currentVersion)) { setSaveState("failed"); setError(toErrorMessage(cause)); } });
  };

  const selectedNode = useMemo(
    () => graph?.nodes.find((node) => node.id === selectedNodeId) ?? null,
    [graph?.nodes, selectedNodeId]
  );
  const selectedEdge = useMemo(
    () => graph?.edges.find((edge) => edge.id === selectedEdgeId) ?? null,
    [graph?.edges, selectedEdgeId]
  );
  const locked = Boolean(graph?.tree.settings.locked);
  const planningHistoryLocked = hasPlanningHistory(graph);
  const storedHome = graph?.tree.settings.homeViewport;
  const homeViewport =
    storedHome &&
    typeof storedHome === "object" &&
    "x" in storedHome &&
    "y" in storedHome &&
    "zoom" in storedHome
      ? {
          x: Number(storedHome.x),
          y: Number(storedHome.y),
          zoom: Number(storedHome.zoom)
        }
      : { x: 0, y: 0, zoom: 1 };

  const createNode = (x: number, y: number) => {
    if (locked || pendingWrites.current > 0 || !mayDiscard()) return Promise.resolve();
    return persist(async () => {
      const id = await workTreeService.createNode(graph!.tree.id, {
          title: project?.recurrenceTrackingMode === "checkin" ? t("新打卡节点") : t("新工作节点"),
        description: "",
        status: "not_started",
        weight: 1,
        includeInProgress: true,
        isOptional: false,
        nodeType: "task",
        positionX: x,
        positionY: y,
        width: 168,
        height: 76,
        deadline: null
      });
      if (isCurrentRoute(currentVersion)) { dirtyRef.current = false; setSelectedEdgeId(null); setSelectedNodeId(id); setInspectorOpen(true); }
    });
  };

  const deleteNode = async (id: string) => {
    if (locked || busy || !mayDiscard()) return;
    if (!window.confirm(t("删除节点会同时删除相关连线，并解除日历关联。确定继续吗？"))) return;
    await persist(async () => {
      await workTreeService.deleteNode(id);
      if (isCurrentRoute(currentVersion)) { dirtyRef.current = false; setSelectedNodeId(null); }
    });
  };

  const duplicateNode = async (id: string) => {
    if (locked || busy) return;
    const node = graph?.nodes.find((item) => item.id === id);
    if (!node) return;
    await persist(() => workTreeService.createNode(graph!.tree.id, {
      ...node,
      title: t("{name} 副本", { name: node.title }),
      positionX: node.positionX + 40,
      positionY: node.positionY + 40,
      deadline: node.deadline
    }).then(() => undefined));
  };

  const restore = async (direction: "undo" | "redo") => {
    if (locked || busy || pendingWrites.current > 0 || !mayDiscard()) return;
    if (planningHistoryLocked) { setError(PLANNING_HISTORY_NOTICE); return; }
    const snapshot = direction === "undo" ? history.undo() : history.redo();
    if (!snapshot) return;
    pendingWrites.current++;
    setBusy(true);
    setSaveState("saving");
    try {
      await enqueueSave(() => workTreeService.replaceGraph(cloneGraph(snapshot)));
      if (!isCurrentRoute(currentVersion)) return;
      setGraph(cloneGraph(snapshot));
      if (projectId) {
        const nextProject = await projectService.get(projectId);
        if (!isCurrentRoute(currentVersion)) return;
        if (nextProject) setProject(nextProject);
      }
      setSaveState("saved");
    } catch (cause) {
      if (isCurrentRoute(currentVersion)) {
        if (direction === "undo") history.redo(); else history.undo();
        setError(toErrorMessage(cause)); setSaveState("failed");
      }
    } finally {
      pendingWrites.current--;
      if (isCurrentRoute(currentVersion)) setBusy(pendingWrites.current > 0);
    }
  };

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (locked || busy || (event.target instanceof HTMLElement && event.target.isContentEditable)) return;
      if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement || event.target instanceof HTMLSelectElement) return;
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "z") {
        event.preventDefault();
        void restore(event.shiftKey ? "redo" : "undo");
      } else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "d" && selectedNodeId) {
        event.preventDefault();
        void duplicateNode(selectedNodeId);
      } else if ((event.key === "Delete" || event.key === "Backspace") && selectedNodeId) {
        event.preventDefault();
        void deleteNode(selectedNodeId);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

  return (
    <div className={`worktree-page ${!sidebarOpen ? "is-sidebar-collapsed" : ""} ${inspectorOpen && project ? "has-inspector" : ""}`}>
      <WorkTreeSidebar
        {...sidebarProps}
        selectedId={projectId}
        favoriteProjectId={graph?.tree.isFavorite ? projectId : undefined}
      />
      <section className="worktree-main">
        {!projectId && <ProjectWorkspaceOverview projects={projectsState.projects} folders={foldersState.catalog}
          loading={projectsState.loading || foldersState.loading} error={error || projectsState.error || foldersState.error}
          onSelect={sidebarProps.onSelect} onSelectFolder={sidebarProps.onSelectFolder}
          onCreate={sidebarProps.onCreate} onCreateFolder={sidebarProps.onCreateFolder}
          onRetry={() => { void projectsState.reload(); void foldersState.reload(); }} />}
        {project && graph && (
          <>
            <header className="worktree-header">
              <button className="workspace-icon-button" aria-label={sidebarOpen ? t("收起项目列表") : t("展开项目列表")} aria-expanded={sidebarOpen} onClick={() => setSidebarOpen(!sidebarOpen)}><WorkspaceIcon name="panel" /></button>
              <div>
                <span className="eyebrow">
                  {t("工作树 ·")}{project.projectType === "recurring" ? t("周期项目") : t("长期项目")}
                </span>
                <h1>{project.name}</h1>
              </div>
              <div className="worktree-header__progress">
                <span>
                  {project.recurrenceTrackingMode === "checkin"
                    ? t("累计打卡率 {progress}%", { progress: project.currentProgress })
                    : t("{done} / {total} 节点", {done: graph.nodes.filter((node) => node.nodeType !== "container" && node.includeInProgress && node.status === "completed").length, total: graph.nodes.filter((node) => node.nodeType !== "container" && node.includeInProgress && node.status !== "skipped").length})}
                </span>
                <ProgressBar value={project.currentProgress} compact animated />
                <small aria-live="polite">{saveState === "saved" ? t("已保存") : saveState === "saving" ? t("正在保存…") : t("保存失败，可重试操作")}</small>
              </div>
              <button
                className="button button--ghost"
                aria-label={graph.tree.isFavorite ? t("取消收藏项目") : t("收藏项目")}
                title={graph.tree.isFavorite ? t("取消收藏") : t("收藏")}
                onClick={() => void persist(() => workTreeService.setFavorite(graph.tree.id, !graph.tree.isFavorite))}
              >
                <WorkspaceIcon name="star" />
              </button>
              <button className="workspace-icon-button" aria-label={t("项目详情")} aria-expanded={inspectorOpen} onClick={() => { if (mayDiscard()) { setSelectedNodeId(null); setSelectedEdgeId(null); dirtyRef.current = false; setInspectorOpen(true); } }}><WorkspaceIcon name="info" /></button>
            </header>
            <div className="worktree-stage">
              {planningHistoryLocked && <div className="state-card" role="status">{t(PLANNING_HISTORY_NOTICE)}</div>}
              {error && <div className="state-card state-card--error worktree-stage__error" role="alert">{t(error)}</div>}
              <ReactFlowProvider>
                <WorkTreeCanvas
                  key={graph.tree.id}
                  initialViewport={{
                    x: graph.tree.viewportX,
                    y: graph.tree.viewportY,
                    zoom: graph.tree.zoom
                  }}
                  homeViewport={homeViewport}
                  locked={locked}
                  nodes={graph.nodes}
                  edges={graph.edges}
                  selectedNodeId={selectedNodeId}
                  canUndo={history.canUndo && !busy && !locked && !planningHistoryLocked}
                  canRedo={history.canRedo && !busy && !locked && !planningHistoryLocked}
                  onSelectNode={selectNode}
                  onSelectEdge={selectEdge}
                  onCreateNode={createNode}
                  onMoveNode={moveNode}
                  onResizeNode={(id, width, height) =>
                    locked || busy ? Promise.resolve() : persist(() => workTreeService.resizeNode(id, width, height))
                  }
                  onConnect={(connection: Connection) => locked || busy ? Promise.resolve() : persist(() => workTreeService.createEdge(graph.tree.id, graph.edges, {
                    sourceNodeId: connection.source!,
                    targetNodeId: connection.target!,
                    relationType: "sequence",
                    isRequired: true,
                    label: null
                  }).then(() => undefined))}
                  onDeleteNode={deleteNode}
                  onDuplicateNode={duplicateNode}
                  onViewport={saveViewport}
                  onUndo={() => restore("undo")}
                  onRedo={() => restore("redo")}
                  onAutoLayout={() => locked || busy ? Promise.resolve() : persist(async () => {
                    const positions = autoLayout(graph.nodes, graph.edges);
                    await workTreeService.moveNodes(
                      graph.tree.id,
                      graph.nodes.flatMap((node) => {
                        const position = positions.get(node.id);
                        return position ? [{ id: node.id, ...position }] : [];
                      })
                    );
                  })}
                  onLockChange={(nextLocked) => pendingWrites.current > 0 ? Promise.resolve() : persist(() => workTreeService.saveSettings(graph.tree.id, { ...graph.tree.settings, locked: nextLocked }))}
                  onSetHome={(viewport) => locked || pendingWrites.current > 0 ? Promise.resolve() : persist(() => workTreeService.saveSettings(graph.tree.id, { ...graph.tree.settings, homeViewport: viewport }))}
                />
              </ReactFlowProvider>
            </div>
          </>
        )}
        {projectId && error && !graph && <div className="worktree-loading" role="alert">{t(error)}<button className="button button--soft" onClick={() => void load(projectId, true)}>{t("重试读取")}</button></div>}
        {loading && !graph && <div className="worktree-loading">{t("正在加载工作树…")}</div>}
      </section>
      {inspectorOpen && project && selectedEdge ? (
        <EdgeEditor
          edge={selectedEdge}
          onClose={closeInspector}
          onDirtyChange={onDirtyChange}
          disabled={busy || locked}
          onSave={(relation: EdgeRelation, label) => persist(() => workTreeService.updateEdge(
            selectedEdge.id,
            relation,
            label,
            graph!.edges,
            selectedEdge
          ), true)}
          onDelete={async () => {
            if (!window.confirm(t("确定删除这条连线吗？"))) return;
            await persist(async () => {
              await workTreeService.deleteEdge(selectedEdge.id);
              if (isCurrentRoute(currentVersion)) { dirtyRef.current = false; setSelectedEdgeId(null); }
            });
          }}
        />
      ) : inspectorOpen && project ? (
        <NodeDetailPanel
          project={project}
          node={selectedNode}
          busy={busy}
          locked={locked}
          onClose={closeInspector}
          onDirtyChange={onDirtyChange}
          onSave={(draft: WorkNodeDraft) => persist(() => workTreeService.updateNode(selectedNode!.id, draft), true)}
          onDelete={() => deleteNode(selectedNode!.id)}
          onDuplicate={() => duplicateNode(selectedNode!.id)}
          onSchedule={(date) => persist(() => workTreeService.scheduleNode(project.id, selectedNode!.id, date, project.currentProgress).then(() => undefined), true)}
          onProgressMode={(mode) => persist(() => projectService.setProgressMode(project.id, mode), true)}
          onEditProject={() => setEditingProject(true)}
          onArchive={async () => {
            if (!window.confirm(t("归档后项目会从安排和工作树列表隐藏。确定继续吗？"))) return;
            await projectService.archive(project.id);
            if (!isCurrentRoute(currentVersion)) return;
            setProject(null);
            setGraph(null);
            await projectsState.reload();
            if (isCurrentRoute(currentVersion)) navigate("/", { replace: true });
          }}
          onReset={async () => {
            if (!window.confirm(t("仅清空该工作树的节点、连线与节点安排关联？项目本身会保留。"))) return;
            if (!locked) await persist(() => workTreeService.reset(graph!.tree.id), true);
          }}
        />
      ) : null}
      {creatingProject && <ProjectForm onClose={() => setCreatingProject(false)} onSaved={async () => { await projectsState.reload(); }} />}
      {creatingFolder && <FolderForm onClose={() => setCreatingFolder(false)} onSaved={async (id) => { await foldersState.reload(); if (isCurrentRoute(currentVersion)) navigate(`/work-trees/folders/${id}`); }} />}
      {editingFolder && (
        <FolderForm
          folder={editingFolder}
          onClose={() => setEditingFolderId(null)}
          onSaved={async () => { await foldersState.reload(); }}
        />
      )}
      {editingProject && project && (
        <ProjectForm
          project={project}
          onClose={() => setEditingProject(false)}
          onSaved={async () => {
            await Promise.all([projectsState.reload(), load(project.id)]);
          }}
        />
      )}
    </div>
  );
}
