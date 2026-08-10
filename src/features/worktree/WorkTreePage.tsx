import { ReactFlowProvider, type Connection } from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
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
import { WorkTreeSidebar } from "./components/WorkTreeSidebar";
import { FolderForm } from "./components/FolderForm";
import { folderService } from "./folderService";
import { useHistory } from "./hooks/useHistory";
import { useProjectFolders } from "./useProjectFolders";
import type { EdgeRelation, WorkNodeDraft, WorkTreeGraph } from "./types";
import { autoLayout } from "./utils/autoLayout";
import { workTreeService } from "./workTreeService";

function cloneGraph(graph: WorkTreeGraph): WorkTreeGraph {
  return structuredClone(graph);
}

export function WorkTreePage() {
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
    if (!folder || !window.confirm(`删除文件夹“${folder.name}”？内部项目会移到未归类，项目和安排不会删除。`)) return;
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
    onSelect: (id: string) => navigate(`/work-trees/${id}`),
    onSelectFolder: (id: string) => navigate(`/work-trees/folders/${id}`),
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

  useEffect(() => {
    if (!projectId && projectsState.projects[0]) {
      navigate(`/work-trees/${projectsState.projects[0].id}`, { replace: true });
    }
  }, [navigate, projectId, projectsState.projects]);

  const load = useCallback(async (
    id: string,
    clearHistory = false,
    showLoading = true
  ) => {
    if (showLoading) setLoading(true);
    setError("");
    try {
      const result = await workTreeService.load(id);
      setProject(result.project);
      setGraph(result.graph);
      if (clearHistory) resetHistory(cloneGraph(result.graph));
      return result.graph;
    } catch (cause) {
      setError(toErrorMessage(cause));
      return null;
    } finally {
      if (showLoading) setLoading(false);
    }
  }, [resetHistory]);

  useEffect(() => {
    setSelectedNodeId(null);
    setSelectedEdgeId(null);
    if (projectId) void load(projectId, true);
    else {
      setProject(null);
      setGraph(null);
    }
  }, [load, projectId]);

  useEffect(() => {
    let cleanup: () => void = () => undefined;
    void subscribeDataChanged((payload) => {
      if (projectId && (payload.entity === "project" || payload.entity === "progress")) {
        void projectService.get(projectId).then((value) => value && setProject(value));
      }
      if (projectId && payload.entity === "worktree") {
        void load(projectId, false, false);
      }
    }).then((value) => { cleanup = value; });
    return () => cleanup();
  }, [load, projectId]);

  const persist = async (action: () => Promise<void>) => {
    if (!projectId || !graph) return;
    setBusy(true);
    setSaveState("saving");
    setError("");
    try {
      await enqueueSave(action);
      const next = await load(projectId, false, false);
      if (next) history.push(cloneGraph(next));
      setSaveState("saved");
    } catch (cause) {
      setSaveState("failed");
      setError(toErrorMessage(cause));
    } finally {
      setBusy(false);
    }
  };

  const moveNode = async (id: string, x: number, y: number) => {
    if (!graph) return;
    const previous = cloneGraph(graph);
    const next = cloneGraph(graph);
    const node = next.nodes.find((item) => item.id === id);
    if (!node || (node.positionX === x && node.positionY === y)) return;
    node.positionX = x;
    node.positionY = y;
    node.updatedAt = new Date().toISOString();
    setGraph(next);
    setSaveState("saving");
    setError("");
    try {
      await enqueueSave(() => workTreeService.moveNode(id, x, y));
      history.push(cloneGraph(next));
      setSaveState("saved");
    } catch (cause) {
      setGraph(previous);
      setSaveState("failed");
      setError(toErrorMessage(cause));
    }
  };

  const saveViewport = (x: number, y: number, zoom: number) => {
    if (!graph) return Promise.resolve();
    const treeId = graph.tree.id;
    setGraph((current) =>
      current
        ? {
            ...current,
            tree: { ...current.tree, viewportX: x, viewportY: y, zoom }
          }
        : current
    );
    setSaveState("saving");
    return enqueueSave(() => workTreeService.saveViewport(treeId, x, y, zoom))
      .then(() => setSaveState("saved"))
      .catch((cause) => {
        setSaveState("failed");
        setError(toErrorMessage(cause));
      });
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

  const createNode = (x: number, y: number) =>
    persist(async () => {
      const id = await workTreeService.createNode(graph!.tree.id, {
          title: project?.recurrenceTrackingMode === "checkin" ? "新打卡节点" : "新工作节点",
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
      setSelectedNodeId(id);
    });

  const deleteNode = async (id: string) => {
    if (!window.confirm("删除节点会同时删除相关连线，并解除日历关联。确定继续吗？")) return;
    await persist(() => workTreeService.deleteNode(id));
    setSelectedNodeId(null);
  };

  const duplicateNode = async (id: string) => {
    const node = graph?.nodes.find((item) => item.id === id);
    if (!node) return;
    await persist(() => workTreeService.createNode(graph!.tree.id, {
      ...node,
      title: `${node.title} 副本`,
      positionX: node.positionX + 40,
      positionY: node.positionY + 40,
      deadline: node.deadline
    }).then(() => undefined));
  };

  const restore = async (direction: "undo" | "redo") => {
    const snapshot = direction === "undo" ? history.undo() : history.redo();
    if (!snapshot) return;
    setBusy(true);
    setSaveState("saving");
    try {
      await workTreeService.replaceGraph(cloneGraph(snapshot));
      setGraph(cloneGraph(snapshot));
      if (projectId) {
        const nextProject = await projectService.get(projectId);
        if (nextProject) setProject(nextProject);
      }
      setSaveState("saved");
    } catch (cause) {
      setError(toErrorMessage(cause));
      setSaveState("failed");
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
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

  if (!projectId && projectsState.projects.length === 0 && !projectsState.loading) {
    return (
      <div className="worktree-page worktree-page--empty">
        <WorkTreeSidebar {...sidebarProps} />
        <div className="worktree-welcome">
          <h1>用工作树拆解长期项目</h1>
          <p>创建项目后，从第一个节点开始规划依赖、分支和完成路径。</p>
          <button className="button button--primary" onClick={() => setCreatingProject(true)}>创建第一个项目</button>
        </div>
        {creatingProject && <ProjectForm onClose={() => setCreatingProject(false)} onSaved={projectsState.reload} />}
        {creatingFolder && <FolderForm onClose={() => setCreatingFolder(false)} onSaved={async (id) => { await foldersState.reload(); navigate(`/work-trees/folders/${id}`); }} />}
      </div>
    );
  }

  return (
    <div className="worktree-page">
      <WorkTreeSidebar
        {...sidebarProps}
        selectedId={projectId}
        favoriteProjectId={graph?.tree.isFavorite ? projectId : undefined}
      />
      <section className="worktree-main">
        {project && graph && (
          <>
            <header className="worktree-header">
              <div>
                <span className="eyebrow">
                  工作树 · {project.projectType === "recurring" ? "周期项目" : "长期项目"}
                </span>
                <h1>{project.name}</h1>
              </div>
              <div className="worktree-header__progress">
                <span>
                  {project.recurrenceTrackingMode === "checkin"
                    ? `累计打卡率 ${project.currentProgress}%`
                    : `${graph.nodes.filter((node) => node.status === "completed").length} / ${graph.nodes.filter((node) => node.status !== "skipped").length} 节点`}
                </span>
                <ProgressBar value={project.currentProgress} compact animated />
                <small aria-live="polite">{saveState === "saved" ? "已保存" : saveState === "saving" ? "正在保存…" : "保存失败，可重试操作"}</small>
              </div>
              <button
                className="button button--ghost"
                aria-label={graph.tree.isFavorite ? "取消收藏项目" : "收藏项目"}
                title={graph.tree.isFavorite ? "取消收藏" : "收藏"}
                onClick={() => void persist(() => workTreeService.setFavorite(graph.tree.id, !graph.tree.isFavorite))}
              >
                {graph.tree.isFavorite ? "★" : "☆"}
              </button>
              <button className="button button--ghost" onClick={() => navigate("/")}>返回安排</button>
            </header>
            <div className="worktree-stage">
              {error && <div className="state-card state-card--error worktree-stage__error" role="alert">{error}</div>}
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
                  canUndo={history.canUndo && !busy}
                  canRedo={history.canRedo && !busy}
                  onSelectNode={(id) => { setSelectedNodeId(id); if (id) setSelectedEdgeId(null); }}
                  onSelectEdge={(id) => { setSelectedEdgeId(id); if (id) setSelectedNodeId(null); }}
                  onCreateNode={createNode}
                  onMoveNode={moveNode}
                  onResizeNode={(id, width, height) =>
                    persist(() => workTreeService.resizeNode(id, width, height))
                  }
                  onConnect={(connection: Connection) => persist(() => workTreeService.createEdge(graph.tree.id, graph.edges, {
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
                  onAutoLayout={() => persist(async () => {
                    const positions = autoLayout(graph.nodes, graph.edges);
                    await workTreeService.moveNodes(
                      graph.tree.id,
                      graph.nodes.flatMap((node) => {
                        const position = positions.get(node.id);
                        return position ? [{ id: node.id, ...position }] : [];
                      })
                    );
                  })}
                  onLockChange={async (nextLocked) => {
                    if (!graph) return;
                    const settings = { ...graph.tree.settings, locked: nextLocked };
                    setGraph({
                      ...graph,
                      tree: { ...graph.tree, settings }
                    });
                    await workTreeService.saveSettings(graph.tree.id, settings);
                  }}
                  onSetHome={async (viewport) => {
                    if (!graph) return;
                    const settings = { ...graph.tree.settings, homeViewport: viewport };
                    setGraph({
                      ...graph,
                      tree: { ...graph.tree, settings }
                    });
                    await workTreeService.saveSettings(graph.tree.id, settings);
                  }}
                />
              </ReactFlowProvider>
            </div>
          </>
        )}
        {loading && !graph && <div className="worktree-loading">正在加载工作树…</div>}
      </section>
      {project && selectedEdge ? (
        <EdgeEditor
          edge={selectedEdge}
          onSave={(relation: EdgeRelation, label) => persist(() => workTreeService.updateEdge(
            selectedEdge.id,
            relation,
            label,
            graph!.edges,
            selectedEdge
          ))}
          onDelete={async () => {
            if (!window.confirm("确定删除这条连线吗？")) return;
            await persist(() => workTreeService.deleteEdge(selectedEdge.id));
            setSelectedEdgeId(null);
          }}
        />
      ) : project ? (
        <NodeDetailPanel
          project={project}
          node={selectedNode}
          busy={busy}
          onSave={(draft: WorkNodeDraft) => persist(() => workTreeService.updateNode(selectedNode!.id, draft))}
          onDelete={() => deleteNode(selectedNode!.id)}
          onDuplicate={() => duplicateNode(selectedNode!.id)}
          onSchedule={(date) => persist(() => workTreeService.scheduleNode(project.id, selectedNode!.id, date, project.currentProgress).then(() => undefined))}
          onProgressMode={(mode) => persist(() => projectService.setProgressMode(project.id, mode))}
          onEditProject={() => setEditingProject(true)}
          onArchive={async () => {
            if (!window.confirm("归档后项目会从安排和工作树列表隐藏。确定继续吗？")) return;
            await projectService.archive(project.id);
            setProject(null);
            setGraph(null);
            await projectsState.reload();
            navigate("/", { replace: true });
          }}
          onReset={async () => {
            if (!window.confirm("仅清空该工作树的节点、连线与节点安排关联？项目本身会保留。")) return;
            await persist(() => workTreeService.reset(graph!.tree.id));
          }}
        />
      ) : null}
      {creatingProject && <ProjectForm onClose={() => setCreatingProject(false)} onSaved={async () => { await projectsState.reload(); }} />}
      {creatingFolder && <FolderForm onClose={() => setCreatingFolder(false)} onSaved={async (id) => { await foldersState.reload(); navigate(`/work-trees/folders/${id}`); }} />}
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
