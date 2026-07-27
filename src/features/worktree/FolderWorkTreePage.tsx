import { ReactFlowProvider, type Connection } from "@xyflow/react";
import { useEffect, useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { ProjectForm } from "../projects/ProjectForm";
import { useProjects } from "../projects/useProjects";
import { ProgressBar } from "../../shared/components/ProgressBar";
import { toErrorMessage } from "../../shared/errors";
import { FolderForm } from "./components/FolderForm";
import { FolderTreeCanvas } from "./components/FolderTreeCanvas";
import { WorkTreeSidebar } from "./components/WorkTreeSidebar";
import { folderService } from "./folderService";
import type { FolderTreeGraph } from "./types";
import { useProjectFolders } from "./useProjectFolders";
import { folderAutoLayout } from "./utils/folderAutoLayout";

export function FolderWorkTreePage() {
  const { folderId } = useParams();
  const navigate = useNavigate();
  const projectsState = useProjects();
  const foldersState = useProjectFolders();
  const [graph, setGraph] = useState<FolderTreeGraph | null>(null);
  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(null);
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const [creatingProject, setCreatingProject] = useState(false);
  const [creatingFolder, setCreatingFolder] = useState(false);
  const [editingFolderId, setEditingFolderId] = useState<string | null>(null);
  const [saveState, setSaveState] = useState<"saved" | "saving" | "failed">("saved");
  const [error, setError] = useState("");

  useEffect(() => {
    if (!folderId) return;
    const next = foldersState.graphs[folderId];
    if (next) setGraph(structuredClone(next));
    else if (!foldersState.loading) {
      setGraph(null);
      setError("文件夹不存在或已被删除。");
    }
  }, [folderId, foldersState.graphs, foldersState.loading]);

  useEffect(() => {
    setSelectedProjectId(null);
    setSelectedEdgeId(null);
  }, [folderId]);

  const selectedNode = useMemo(
    () => graph?.nodes.find((node) => node.projectId === selectedProjectId) ?? null,
    [graph, selectedProjectId]
  );
  const selectedEdge = useMemo(
    () => graph?.edges.find((edge) => edge.id === selectedEdgeId) ?? null,
    [graph, selectedEdgeId]
  );
  const editingFolder = foldersState.catalog.folders.find((folder) => folder.id === editingFolderId);
  const locked = Boolean(graph?.folder.settings.locked);
  const home = graph?.folder.settings.homeViewport;
  const homeViewport = home && typeof home === "object" && "x" in home && "y" in home && "zoom" in home
    ? { x: Number(home.x), y: Number(home.y), zoom: Number(home.zoom) }
    : { x: 0, y: 0, zoom: 1 };

  const run = async (action: () => Promise<void>, reload = true) => {
    setSaveState("saving");
    setError("");
    try {
      await action();
      if (reload && folderId) {
        const next = await folderService.load(folderId);
        setGraph(next);
        await foldersState.reload();
      }
      setSaveState("saved");
    } catch (cause) {
      setSaveState("failed");
      setError(toErrorMessage(cause));
    }
  };

  const moveProject = (projectId: string, targetFolderId: string | null) => {
    void run(async () => {
      await folderService.moveProject(projectId, targetFolderId);
      if (projectId === selectedProjectId) setSelectedProjectId(null);
    });
  };
  const deleteFolder = (id: string) => {
    const folder = foldersState.catalog.folders.find((item) => item.id === id);
    if (!folder || !window.confirm(`删除文件夹“${folder.name}”？项目会移到未归类，项目和安排不会删除。`)) return;
    void run(async () => {
      await folderService.delete(id);
      if (id === folderId) navigate("/work-trees", { replace: true });
    }, false);
  };

  const sidebarProps = {
    projects: projectsState.projects,
    folders: foldersState.catalog,
    folderGraphs: foldersState.graphs,
    selectedFolderId: folderId,
    loading: projectsState.loading || foldersState.loading,
    onSelect: (id: string) => navigate(`/work-trees/${id}`),
    onSelectFolder: (id: string) => navigate(`/work-trees/folders/${id}`),
    onCreate: () => setCreatingProject(true),
    onCreateFolder: () => setCreatingFolder(true),
    onEditFolder: (id: string) => setEditingFolderId(id),
    onDeleteFolder: deleteFolder,
    onMoveProject: moveProject
  };

  return (
    <div className="worktree-page">
      <WorkTreeSidebar {...sidebarProps} />
      <section className="worktree-main">
        {graph && (
          <>
            <header className="worktree-header">
              <div>
                <span className="eyebrow">文件夹工作树 · 独立于安排区</span>
                <h1>📁 {graph.folder.name}</h1>
              </div>
              <div className="worktree-header__progress">
                <span>{graph.folder.memberCount} 个项目 · 等权平均</span>
                <ProgressBar value={graph.folder.totalProgress} compact animated />
                <small>{saveState === "saved" ? "已保存" : saveState === "saving" ? "正在保存…" : "保存失败"}</small>
              </div>
              <button className="button button--ghost" onClick={() => setEditingFolderId(graph.folder.id)}>编辑文件夹</button>
              <button className="button button--ghost" onClick={() => navigate("/")}>返回安排</button>
            </header>
            <div className="worktree-stage">
              {error && <div className="state-card state-card--error worktree-stage__error" role="alert">{error}</div>}
              {graph.nodes.length === 0 && (
                <div className="folder-tree-empty">从左侧“未归类项目”拖入这个文件夹，项目会自动成为节点。</div>
              )}
              <ReactFlowProvider>
                <FolderTreeCanvas
                  key={graph.folder.id}
                  initialViewport={{ x: graph.folder.viewportX, y: graph.folder.viewportY, zoom: graph.folder.zoom }}
                  homeViewport={homeViewport}
                  locked={locked}
                  nodes={graph.nodes}
                  edges={graph.edges}
                  selectedProjectId={selectedProjectId}
                  onSelectProject={(id) => { setSelectedProjectId(id); if (id) setSelectedEdgeId(null); }}
                  onSelectEdge={(id) => { setSelectedEdgeId(id); if (id) setSelectedProjectId(null); }}
                  onOpenProject={(id) => navigate(`/work-trees/${id}`)}
                  onMoveNode={async (id, x, y) => {
                    if (!graph) return;
                    setGraph({
                      ...graph,
                      nodes: graph.nodes.map((node) => node.projectId === id ? { ...node, positionX: x, positionY: y } : node)
                    });
                    await run(() => folderService.moveNode(id, x, y), false);
                  }}
                  onResizeNode={(id, width, height) => run(() => folderService.resizeNode(id, width, height))}
                  onConnect={(connection: Connection) => run(() =>
                    folderService.createEdge(graph, connection.source!, connection.target!).then(() => undefined)
                  )}
                  onRemoveProject={(id) => run(() => folderService.moveProject(id, null))}
                  onViewport={(x, y, zoom) => run(() => folderService.saveViewport(graph.folder.id, x, y, zoom), false)}
                  onAutoLayout={() => run(async () => {
                    const positions = folderAutoLayout(graph.nodes, graph.edges);
                    await folderService.moveNodes(
                      graph.folder.id,
                      graph.nodes.flatMap((node) => {
                        const point = positions.get(node.projectId);
                        return point ? [{ projectId: node.projectId, ...point }] : [];
                      })
                    );
                  })}
                  onLockChange={async (nextLocked) => {
                    const settings = { ...graph.folder.settings, locked: nextLocked };
                    setGraph({ ...graph, folder: { ...graph.folder, settings } });
                    await run(() => folderService.saveSettings(graph.folder.id, settings), false);
                  }}
                  onSetHome={async (viewport) => {
                    const settings = { ...graph.folder.settings, homeViewport: viewport };
                    setGraph({ ...graph, folder: { ...graph.folder, settings } });
                    await run(() => folderService.saveSettings(graph.folder.id, settings), false);
                  }}
                />
              </ReactFlowProvider>
            </div>
          </>
        )}
        {!graph && foldersState.loading && <div className="worktree-loading">正在加载文件夹工作树…</div>}
      </section>
      {graph && (
        <aside className="node-panel">
          {selectedNode ? (
            <>
              <span className="eyebrow">项目节点</span>
              <h2>{selectedNode.name}</h2>
              <p>{selectedNode.description || "暂无项目说明。"}</p>
              <dl className="project-card__facts">
                <div><dt>状态</dt><dd>{selectedNode.status === "active" ? "进行中" : selectedNode.status === "paused" ? "已暂停" : "已完成"}</dd></div>
                <div><dt>当前进度</dt><dd>{selectedNode.currentProgress}%</dd></div>
              </dl>
              <div className="node-panel__actions">
                <button className="button button--primary" onClick={() => navigate(`/work-trees/${selectedNode.projectId}`)}>打开项目工作树</button>
                <button className="button button--ghost" onClick={() => moveProject(selectedNode.projectId, null)}>移到未归类</button>
              </div>
            </>
          ) : selectedEdge ? (
            <>
              <span className="eyebrow">先后关系</span>
              <h2>项目顺序连线</h2>
              <p>箭头表示源项目排在目标项目前面，只影响文件夹内部顺序。</p>
              <button className="button button--danger-ghost" onClick={() => void run(() => folderService.deleteEdge(selectedEdge.id, graph.folder.id))}>删除连线</button>
            </>
          ) : (
            <>
              <span className="eyebrow">文件夹设置</span>
              <h2>{graph.folder.name}</h2>
              <p>{graph.folder.description || "文件夹只组织工作树，不会改变日历与安排。"}</p>
              <ol className="folder-order-list">
                {graph.orderedProjectIds.map((id) => <li key={id}>{graph.nodes.find((node) => node.projectId === id)?.name}</li>)}
              </ol>
            </>
          )}
        </aside>
      )}
      {creatingProject && <ProjectForm onClose={() => setCreatingProject(false)} onSaved={projectsState.reload} />}
      {creatingFolder && <FolderForm onClose={() => setCreatingFolder(false)} onSaved={async (id) => { await foldersState.reload(); navigate(`/work-trees/folders/${id}`); }} />}
      {editingFolder && <FolderForm folder={editingFolder} onClose={() => setEditingFolderId(null)} onSaved={async () => { await foldersState.reload(); }} />}
    </div>
  );
}
