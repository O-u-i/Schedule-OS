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
import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent } from "react";
import type { WorkEdge, WorkNode } from "../types";
import { useCanvasInteraction, useCanvasAriaLabels } from "../useCanvasInteraction";
import { CanvasContextMenu, CanvasToolbar, CanvasZoomControls } from "./CanvasChrome";
import { WorkNodeCard, type WorkFlowNode } from "./WorkNodeCard";
import { WorkspaceIcon } from "./WorkspaceIcon";
import "./canvas.css";

const nodeTypes = { workNode: WorkNodeCard };
const edgeColors: Record<WorkEdge["relationType"], string> = {
  dependency: "#b75a48",
  sequence: "#677681",
  parallel: "#71608c",
  optional: "#a3762b",
  merge: "#367765",
  reference: "#88969b"
};

interface Props {
  initialViewport: { x: number; y: number; zoom: number };
  homeViewport: { x: number; y: number; zoom: number };
  locked: boolean;
  nodes: WorkNode[];
  edges: WorkEdge[];
  selectedNodeId: string | null;
  canUndo: boolean;
  canRedo: boolean;
  onSelectNode: (id: string | null) => void;
  onSelectEdge: (id: string | null) => void;
  onCreateNode: (x: number, y: number) => Promise<void>;
  onMoveNode: (id: string, x: number, y: number) => Promise<void>;
  onResizeNode: (id: string, width: number, height: number) => Promise<void>;
  onConnect: (connection: Connection) => Promise<void>;
  onDeleteNode: (id: string) => Promise<void>;
  onDuplicateNode: (id: string) => Promise<void>;
  onViewport: (x: number, y: number, zoom: number) => Promise<void>;
  onUndo: () => Promise<void>;
  onRedo: () => Promise<void>;
  onAutoLayout: () => Promise<void>;
  onLockChange: (locked: boolean) => Promise<void>;
  onSetHome: (viewport: { x: number; y: number; zoom: number }) => Promise<void>;
}

export function WorkTreeCanvas(props: Props) {
  const { t } = useI18n();
  const ariaLabelConfig = useCanvasAriaLabels();
  const reactFlow = useReactFlow<WorkFlowNode, Edge>();
  const [flowNodes, setFlowNodes] = useState<WorkFlowNode[]>([]);
  const [menu, setMenu] = useState<{ id: string; x: number; y: number } | null>(null);
  const interaction = useCanvasInteraction();
  const panning = interaction.panning;
  const closeMenu = useCallback(() => setMenu(null), []);
  const canvasRef = useRef<HTMLDivElement>(null);
  const selectedNodeId = useRef(props.selectedNodeId);
  selectedNodeId.current = props.selectedNodeId;

  useEffect(() => {
    setFlowNodes(
      props.nodes.map((node) => ({
        id: node.id,
        type: "workNode",
        position: { x: node.positionX, y: node.positionY },
        data: { node, editable: !props.locked && !panning },
        selected: node.id === selectedNodeId.current,
        style: { width: node.width, height: node.height }
      }))
    );
  }, [props.nodes, props.locked, panning]);

  useEffect(() => {
    setFlowNodes((current) =>
      current.map((node) => ({ ...node, selected: node.id === props.selectedNodeId }))
    );
  }, [props.selectedNodeId]);

  const flowEdges = useMemo<Edge[]>(
    () => {
      const titles = new Map(props.nodes.map((node) => [node.id, node.title]));
      return props.edges.map((edge) => ({
        id: edge.id,
        source: edge.sourceNodeId,
        target: edge.targetNodeId,
        ariaLabel: t("关系：{source} → {target}", { source: titles.get(edge.sourceNodeId) ?? edge.sourceNodeId, target: titles.get(edge.targetNodeId) ?? edge.targetNodeId }),
        label: edge.label || t({
          dependency: "依赖",
          sequence: "顺序",
          parallel: "并行",
          optional: "可选",
          merge: "汇合",
          reference: "参考"
        }[edge.relationType]),
        markerEnd: { type: MarkerType.ArrowClosed, color: edgeColors[edge.relationType] },
        animated: false,
        labelStyle: { fill: "var(--canvas-muted)", fontSize: 12, fontWeight: 500 },
        labelBgStyle: { fill: "var(--canvas-paper)", fillOpacity: 0.95 },
        labelBgPadding: [6, 4] as [number, number],
        labelBgBorderRadius: 4,
        style: {
          stroke: edgeColors[edge.relationType], strokeWidth: 1.6,
          strokeDasharray: edge.relationType === "reference" ? "6 5" : undefined
        }
      }));
    },
    [props.edges, props.nodes, t]
  );

  const changes = (items: NodeChange<WorkFlowNode>[]) => {
    if (props.locked || panning) return;
    setFlowNodes((current) => applyNodeChanges(items, current));
    for (const item of items) {
      if (
        item.type === "dimensions" &&
        item.resizing === false &&
        item.dimensions
      ) {
        void props.onResizeNode(item.id, item.dimensions.width, item.dimensions.height);
      }
    }
  };

  const paneDoubleClick = (event: MouseEvent) => {
    if (props.locked || panning) return;
    const position = reactFlow.screenToFlowPosition({ x: event.clientX, y: event.clientY });
    void props.onCreateNode(position.x, position.y);
  };

  const createAtViewportCenter = () => {
    if (props.locked) return;
    const bounds = canvasRef.current?.getBoundingClientRect();
    if (!bounds) return;
    const position = reactFlow.screenToFlowPosition({
      x: bounds.left + bounds.width / 2,
      y: bounds.top + bounds.height / 2
    });
    void props.onCreateNode(position.x, position.y);
  };

  return (
    <div
      className={`worktree-canvas canvas-surface ${panning ? "is-panning" : ""} ${props.locked ? "is-locked" : ""}`}
      ref={canvasRef}
      onClick={() => setMenu(null)}
      onDoubleClick={(event) => {
        if ((event.target as Element).classList.contains("react-flow__pane")) {
          paneDoubleClick(event);
        }
      }}
    >
      <CanvasToolbar label={t("工作树工具")}  locked={props.locked} panMode={interaction.panMode} onPanMode={interaction.setPanMode} showMiniMap={interaction.showMiniMap} onMiniMap={interaction.setShowMiniMap}>
        <button title={t("在当前画布中心新建节点")}  aria-label={t("新建节点")}  disabled={props.locked} onClick={createAtViewportCenter}>{t("＋ 节点")}</button>
        <button title={t("撤销 Ctrl+Z")}  aria-label={t("撤销")}  disabled={props.locked || !props.canUndo} onClick={() => void props.onUndo()}><WorkspaceIcon name="undo" /></button>
        <button title={t("重做 Ctrl+Shift+Z")}  aria-label={t("重做")}  disabled={props.locked || !props.canRedo} onClick={() => void props.onRedo()}><WorkspaceIcon name="redo" /></button>
        <button title={t("自动布局")}  aria-label={t("自动布局")}  disabled={props.locked} onClick={() => void props.onAutoLayout()}>{t("自动布局")}</button>
        <button title={t("把所有节点放入可见区域")}  aria-label={t("适应画布")}  disabled={props.locked || props.nodes.length === 0} onClick={() => void reactFlow.fitView({ padding: 0.25 })}>{t("适应画布")}</button>
        <button
          title={t(props.locked ? "解除画布锁定" : "锁定节点、缩放和画布位置")}
          aria-pressed={props.locked}
          onClick={() => void props.onLockChange(!props.locked)}
        >
          {t(props.locked ? "已锁定" : "锁定")}
        </button>
        <button
          title={t("把当前位置和缩放设为归位点")}
          disabled={props.locked}
          onClick={() => void props.onSetHome(reactFlow.getViewport())}
        >
          {t("设为归位点")}
        </button>
        <button
          title={t("回到保存的归位点")}
          disabled={props.locked}
          onClick={() => void reactFlow.setViewport(props.homeViewport, { duration: window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ? 0 : 280 })}
        >
          {t("归位")}
        </button>
      </CanvasToolbar>
      <ReactFlow<WorkFlowNode, Edge>
        nodes={flowNodes}
        edges={flowEdges}
        nodeTypes={nodeTypes}
        onNodesChange={changes}
        onNodeClick={(_, node) => !panning && props.onSelectNode(node.id)}
        onEdgeClick={(_, edge) => !panning && props.onSelectEdge(edge.id)}
        onPaneClick={() => {
          props.onSelectNode(null);
        }}
        onNodeDragStop={(_, node) => !props.locked && !panning && void props.onMoveNode(node.id, node.position.x, node.position.y)}
        onConnect={(connection) => {
          if (!props.locked && !panning && connection.source && connection.target) void props.onConnect(connection);
        }}
        onNodeContextMenu={(event, node) => {
          if (props.locked || panning) return;
          event.preventDefault();
          props.onSelectNode(node.id);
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
        connectionLineStyle={{ stroke: "#367765", strokeWidth: 2 }}
      >
        <Background variant={BackgroundVariant.Dots} gap={24} size={1} color="var(--canvas-grid)" />
        {!props.locked && <CanvasZoomControls />}
        {interaction.showMiniMap && <MiniMap style={{ right: 60, width: 150, height: 100 }} pannable={!props.locked} zoomable={!props.locked} nodeColor={(node) => {
          const item = (node.data as { node: WorkNode }).node;
          return item.nodeType === "container" ? "#b7bfc0" : item.status === "completed" ? "#367765" : item.status === "blocked" ? "#b75a48" : "#849694";
        }} />}
      </ReactFlow>
      {props.nodes.length === 0 && <div className="canvas-empty">
        <div className="canvas-empty__diagram" aria-hidden="true"><i /><span /><i /></div>
        <h2>{t("从一个清晰的行动开始")}</h2>
        <p>{t("双击空白处创建节点，再把它们连接成完成路径。")}</p>
        <button className="button" disabled={props.locked} onClick={createAtViewportCenter}>{t("新建第一个节点")}</button>
      </div>}
      <div className="canvas-caption" role="status">
        <span>{t("{count} 个行动", { count: props.nodes.filter((node) => node.nodeType !== "container").length })}</span>
        <span>{t("{count} 条关系", { count: props.edges.length })}</span>
        <span>{t(props.locked ? "画布已锁定" : panning ? "漫游中" : "选择模式")}</span>
      </div>
      {menu && (
        <CanvasContextMenu x={menu.x} y={menu.y} onClose={closeMenu}>
          <button role="menuitem" onClick={() => { setMenu(null); void props.onDuplicateNode(menu.id); }}>{t("复制节点")}</button>
          <button role="menuitem" onClick={() => { setMenu(null); void props.onDeleteNode(menu.id); }}>{t("删除节点")}</button>
        </CanvasContextMenu>
      )}
    </div>
  );
}
