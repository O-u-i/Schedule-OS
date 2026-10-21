import { useI18n } from "../../../shared/i18n";
import {
  applyNodeChanges,
  Background,
  BackgroundVariant,
  MarkerType,
  MiniMap,
  ReactFlow,
  useReactFlow,
  type Connection,
  type Edge,
  type NodeChange
} from "@xyflow/react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { FolderEdge, FolderMemberNode } from "../types";
import { useCanvasInteraction, useCanvasAriaLabels } from "../useCanvasInteraction";
import { CanvasContextMenu, CanvasToolbar, CanvasZoomControls } from "./CanvasChrome";
import { FolderProjectNode, type FolderFlowNode } from "./FolderProjectNode";
import "./canvas.css";

const nodeTypes = { folderProject: FolderProjectNode };

interface Props {
  initialViewport: { x: number; y: number; zoom: number };
  homeViewport: { x: number; y: number; zoom: number };
  locked: boolean;
  nodes: FolderMemberNode[];
  edges: FolderEdge[];
  selectedProjectId: string | null;
  onSelectProject: (id: string | null) => void;
  onOpenProject: (id: string) => void;
  onMoveNode: (id: string, x: number, y: number) => Promise<void>;
  onResizeNode: (id: string, width: number, height: number) => Promise<void>;
  onConnect: (connection: Connection) => Promise<void>;
  onSelectEdge: (id: string | null) => void;
  onRemoveProject: (id: string) => Promise<void>;
  onViewport: (x: number, y: number, zoom: number) => Promise<void>;
  onAutoLayout: () => Promise<void>;
  onLockChange: (locked: boolean) => Promise<void>;
  onSetHome: (viewport: { x: number; y: number; zoom: number }) => Promise<void>;
}

export function FolderTreeCanvas(props: Props) {
  const { t } = useI18n();
  const ariaLabelConfig = useCanvasAriaLabels();
  const flow = useReactFlow<FolderFlowNode, Edge>();
  const onOpenProject = useRef(props.onOpenProject);
  onOpenProject.current = props.onOpenProject;
  const [flowNodes, setFlowNodes] = useState<FolderFlowNode[]>([]);
  const interaction = useCanvasInteraction();
  const panning = interaction.panning;
  const [menu, setMenu] = useState<{ id: string; x: number; y: number } | null>(null);
  const closeMenu = useCallback(() => setMenu(null), []);
  const selectedId = useRef(props.selectedProjectId);
  selectedId.current = props.selectedProjectId;

  useEffect(() => {
    setFlowNodes(props.nodes.map((node) => ({
      id: node.projectId,
      type: "folderProject",
      position: { x: node.positionX, y: node.positionY },
      data: { node, editable: !props.locked && !panning, onOpen: () => onOpenProject.current(node.projectId) },
      selected: node.projectId === selectedId.current,
      style: { width: node.width, height: node.height }
    })));
  }, [props.nodes, props.locked, panning]);

  useEffect(() => {
    setFlowNodes((nodes) => nodes.map((node) => ({
      ...node,
      selected: node.id === props.selectedProjectId
    })));
  }, [props.selectedProjectId]);

  const edges = useMemo<Edge[]>(() => {
    const names = new Map(props.nodes.map((node) => [node.projectId, node.name]));
    return props.edges.map((edge) => ({
    id: edge.id,
    source: edge.sourceProjectId,
    target: edge.targetProjectId,
    ariaLabel: t("关系：{source} → {target}", { source: names.get(edge.sourceProjectId) ?? edge.sourceProjectId, target: names.get(edge.targetProjectId) ?? edge.targetProjectId }),
    label: t("先后"),
    markerEnd: { type: MarkerType.ArrowClosed, color: "#64748b" },
    style: { stroke: "#677681", strokeWidth: 1.6 },
    labelStyle: { fill: "var(--canvas-muted)", fontSize: 12, fontWeight: 500 },
    labelBgStyle: { fill: "var(--canvas-paper)", fillOpacity: 0.95 },
    labelBgPadding: [6, 4] as [number, number],
    labelBgBorderRadius: 4
  }));
  }, [props.edges, props.nodes, t]);

  const onNodesChange = (changes: NodeChange<FolderFlowNode>[]) => {
    if (props.locked || panning) return;
    setFlowNodes((nodes) => applyNodeChanges(changes, nodes));
    for (const change of changes) {
      if (change.type === "dimensions" && change.resizing === false && change.dimensions) {
        void props.onResizeNode(change.id, change.dimensions.width, change.dimensions.height);
      }
    }
  };

  return (
    <div className={`worktree-canvas canvas-surface ${panning ? "is-panning" : ""} ${props.locked ? "is-locked" : ""}`} onClick={closeMenu}>
      <CanvasToolbar label={t("文件夹工作树工具")}  kind="projects" locked={props.locked} panMode={interaction.panMode} onPanMode={interaction.setPanMode} showMiniMap={interaction.showMiniMap} onMiniMap={interaction.setShowMiniMap}>
        <button disabled={props.locked || props.nodes.length === 0} onClick={() => void props.onAutoLayout()}>{t("自动布局")}</button>
        <button aria-label={t("适应画布")}  disabled={props.locked || props.nodes.length === 0} onClick={() => void flow.fitView({ padding: 0.25 })}>{t("适应画布")}</button>
        <button
          title={t(props.locked ? "解除画布锁定" : "锁定节点、缩放和画布位置")}
          aria-pressed={props.locked}
          onClick={() => void props.onLockChange(!props.locked)}
        >
          {t(props.locked ? "已锁定" : "锁定")}
        </button>
        <button disabled={props.locked} onClick={() => void props.onSetHome(flow.getViewport())}>{t("设为归位点")}</button>
        <button disabled={props.locked} onClick={() => void flow.setViewport(props.homeViewport, { duration: window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ? 0 : 280 })}>{t("归位")}</button>
      </CanvasToolbar>
      <ReactFlow<FolderFlowNode, Edge>
        nodes={flowNodes}
        edges={edges}
        nodeTypes={nodeTypes}
        onNodesChange={onNodesChange}
        onNodeClick={(_, node) => !panning && props.onSelectProject(node.id)}
        onNodeDoubleClick={(_, node) => !panning && props.onOpenProject(node.id)}
        onEdgeClick={(_, edge) => !panning && props.onSelectEdge(edge.id)}
        onPaneClick={() => {
          props.onSelectProject(null);
          props.onSelectEdge(null);
        }}
        onNodeDragStop={(_, node) => {
          if (!props.locked && !panning) void props.onMoveNode(node.id, node.position.x, node.position.y);
        }}
        onConnect={(connection) => {
          if (!props.locked && !panning && connection.source && connection.target) void props.onConnect(connection);
        }}
        onNodeContextMenu={(event, node) => {
          if (props.locked || panning) return;
          event.preventDefault();
          props.onSelectProject(node.id);
          setMenu({ id: node.id, x: event.clientX, y: event.clientY });
        }}
        onMoveEnd={(_, viewport) => !props.locked && void props.onViewport(viewport.x, viewport.y, viewport.zoom)}
        defaultViewport={props.initialViewport}
        minZoom={0.2}
        maxZoom={2.5}
        autoPanOnNodeDrag={false}
        multiSelectionKeyCode={["Control", "Meta"]}
        deleteKeyCode={null}
        selectionOnDrag={!props.locked && !panning}
        panOnDrag={!props.locked && (panning ? [0, 1, 2] : [1, 2])}
        nodesDraggable={!props.locked && !panning}
        nodesConnectable={!props.locked && !panning}
        elementsSelectable={!panning}
        zoomOnScroll={!props.locked}
        zoomOnPinch={!props.locked}
        zoomOnDoubleClick={false}
        ariaLabelConfig={ariaLabelConfig}
        defaultEdgeOptions={{ type: "smoothstep" }}
        connectionLineStyle={{ stroke: "#64748b", strokeWidth: 2 }}
      >
        <Background variant={BackgroundVariant.Dots} gap={24} size={1} color="var(--canvas-grid)" />
        {!props.locked && <CanvasZoomControls />}
        {interaction.showMiniMap && <MiniMap
          style={{ right: 60, width: 150, height: 100 }}
          pannable={!props.locked}
          zoomable={!props.locked}
          nodeColor={(node) => (node.data as { node?: FolderMemberNode }).node?.customColor ?? "#64748b"}
        />}
      </ReactFlow>
      <div className="canvas-caption" role="status"><span>{t("{count} 个项目", { count: props.nodes.length })}</span><span>{t("{count} 条关系", { count: props.edges.length })}</span><span>{t(props.locked ? "画布已锁定" : panning ? "漫游中" : "选择模式")}</span></div>
      {menu && (
        <CanvasContextMenu x={menu.x} y={menu.y} onClose={closeMenu}>
          <button role="menuitem" onClick={() => { setMenu(null); props.onOpenProject(menu.id); }}>{t("打开项目工作树")}</button>
          <button role="menuitem" onClick={() => { setMenu(null); void props.onRemoveProject(menu.id); }}>{t("移到未归类")}</button>
        </CanvasContextMenu>
      )}
    </div>
  );
}
