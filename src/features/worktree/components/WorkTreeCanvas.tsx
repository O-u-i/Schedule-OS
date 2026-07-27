import {
  applyNodeChanges,
  Background,
  BackgroundVariant,
  Controls,
  MarkerType,
  MiniMap,
  ReactFlow,
  useReactFlow,
  type Connection,
  type Edge,
  type NodeChange
} from "@xyflow/react";
import { useEffect, useMemo, useRef, useState, type MouseEvent } from "react";
import type { WorkEdge, WorkNode } from "../types";
import { WorkNodeCard, type WorkFlowNode } from "./WorkNodeCard";

const nodeTypes = { workNode: WorkNodeCard };
const edgeColors: Record<WorkEdge["relationType"], string> = {
  dependency: "#e55353",
  sequence: "#64748b",
  parallel: "#7c3aed",
  optional: "#d97706",
  merge: "#059669",
  reference: "#94a3b8"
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
  const reactFlow = useReactFlow<WorkFlowNode, Edge>();
  const [flowNodes, setFlowNodes] = useState<WorkFlowNode[]>([]);
  const [menu, setMenu] = useState<{ id: string; x: number; y: number } | null>(null);
  const [shiftPressed, setShiftPressed] = useState(false);
  const canvasRef = useRef<HTMLDivElement>(null);
  const selectedNodeId = useRef(props.selectedNodeId);
  selectedNodeId.current = props.selectedNodeId;

  useEffect(() => {
    const keyDown = (event: KeyboardEvent) => {
      if (event.key === "Shift") setShiftPressed(true);
    };
    const keyUp = (event: KeyboardEvent) => {
      if (event.key === "Shift") setShiftPressed(false);
    };
    const blur = () => setShiftPressed(false);
    window.addEventListener("keydown", keyDown);
    window.addEventListener("keyup", keyUp);
    window.addEventListener("blur", blur);
    return () => {
      window.removeEventListener("keydown", keyDown);
      window.removeEventListener("keyup", keyUp);
      window.removeEventListener("blur", blur);
    };
  }, []);

  useEffect(() => {
    setFlowNodes(
      props.nodes.map((node) => ({
        id: node.id,
        type: "workNode",
        position: { x: node.positionX, y: node.positionY },
        data: { node },
        selected: node.id === selectedNodeId.current,
        style: { width: node.width, height: node.height }
      }))
    );
  }, [props.nodes]);

  useEffect(() => {
    setFlowNodes((current) =>
      current.map((node) => ({ ...node, selected: node.id === props.selectedNodeId }))
    );
  }, [props.selectedNodeId]);

  const flowEdges = useMemo<Edge[]>(
    () =>
      props.edges.map((edge) => ({
        id: edge.id,
        source: edge.sourceNodeId,
        target: edge.targetNodeId,
        label: edge.label || {
          dependency: "依赖",
          sequence: "顺序",
          parallel: "并行",
          optional: "可选",
          merge: "汇合",
          reference: "参考"
        }[edge.relationType],
        markerEnd: { type: MarkerType.ArrowClosed, color: edgeColors[edge.relationType] },
        animated: edge.relationType === "parallel",
        style: {
          stroke: edgeColors[edge.relationType],
          strokeDasharray: edge.relationType === "reference" ? "6 5" : undefined
        }
      })),
    [props.edges]
  );

  const changes = (items: NodeChange<WorkFlowNode>[]) => {
    if (props.locked) return;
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
    if (props.locked) return;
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
      className="worktree-canvas"
      ref={canvasRef}
      onClick={() => setMenu(null)}
      onDoubleClick={(event) => {
        if ((event.target as Element).classList.contains("react-flow__pane")) {
          paneDoubleClick(event);
        }
      }}
    >
      <div className="worktree-toolbar" role="toolbar" aria-label="工作树工具">
        <button title="在当前画布中心新建节点" aria-label="新建节点" disabled={props.locked} onClick={createAtViewportCenter}>＋ 节点</button>
        <button title="撤销 Ctrl+Z" aria-label="撤销" disabled={!props.canUndo} onClick={() => void props.onUndo()}>↶</button>
        <button title="重做 Ctrl+Shift+Z" aria-label="重做" disabled={!props.canRedo} onClick={() => void props.onRedo()}>↷</button>
        <button title="自动布局" aria-label="自动布局" disabled={props.locked} onClick={() => void props.onAutoLayout()}>自动布局</button>
        <button title="适应画布" aria-label="适应画布" onClick={() => void reactFlow.fitView({ padding: 0.25 })}>居中</button>
        <button
          title={props.locked ? "解除画布锁定" : "锁定节点、缩放和画布位置"}
          aria-pressed={props.locked}
          onClick={() => void props.onLockChange(!props.locked)}
        >
          {props.locked ? "🔒 已锁定" : "🔓 锁定"}
        </button>
        <button
          title="把当前位置和缩放设为归位点"
          disabled={props.locked}
          onClick={() => void props.onSetHome(reactFlow.getViewport())}
        >
          设为归位点
        </button>
        <button
          title="回到保存的归位点"
          onClick={() => void reactFlow.setViewport(props.homeViewport, { duration: 280 })}
        >
          归位
        </button>
        <span className={`worktree-toolbar__hint ${shiftPressed ? "is-active" : ""}`}>
          {shiftPressed ? "Shift 拖动画布" : "按住 Shift 拖动"}
        </span>
      </div>
      <ReactFlow<WorkFlowNode, Edge>
        nodes={flowNodes}
        edges={flowEdges}
        nodeTypes={nodeTypes}
        onNodesChange={changes}
        onNodeClick={(_, node) => !props.locked && props.onSelectNode(node.id)}
        onEdgeClick={(_, edge) => !props.locked && props.onSelectEdge(edge.id)}
        onPaneClick={() => {
          props.onSelectNode(null);
          props.onSelectEdge(null);
        }}
        onNodeDragStop={(_, node) => !props.locked && void props.onMoveNode(node.id, node.position.x, node.position.y)}
        onConnect={(connection) => {
          if (!props.locked && connection.source && connection.target) void props.onConnect(connection);
        }}
        onNodeContextMenu={(event, node) => {
          if (props.locked) return;
          event.preventDefault();
          props.onSelectNode(node.id);
          setMenu({ id: node.id, x: event.clientX, y: event.clientY });
        }}
        onMoveEnd={(_, viewport) => void props.onViewport(viewport.x, viewport.y, viewport.zoom)}
        defaultViewport={props.initialViewport}
        minZoom={0.2}
        maxZoom={2.5}
        autoPanOnNodeDrag={false}
        multiSelectionKeyCode={["Control", "Meta"]}
        deleteKeyCode={null}
        selectionOnDrag={!props.locked && !shiftPressed}
        panOnDrag={!props.locked && (shiftPressed ? [0, 1, 2] : [1, 2])}
        nodesDraggable={!props.locked && !shiftPressed}
        nodesConnectable={!props.locked}
        elementsSelectable={!props.locked && !shiftPressed}
        zoomOnScroll={!props.locked}
        zoomOnPinch={!props.locked}
        zoomOnDoubleClick={!props.locked}
        defaultEdgeOptions={{ type: "smoothstep" }}
        connectionLineStyle={{ stroke: "#4f46e5", strokeWidth: 2 }}
      >
        <Background variant={BackgroundVariant.Dots} gap={20} size={1.2} />
        <Controls showInteractive={false} />
        <MiniMap pannable={!props.locked} zoomable={!props.locked} nodeColor="#7c85f6" />
      </ReactFlow>
      {menu && (
        <div className="worktree-context-menu" style={{ left: menu.x, top: menu.y }} role="menu" onClick={(event) => event.stopPropagation()}>
          <button role="menuitem" onClick={() => { setMenu(null); void props.onDuplicateNode(menu.id); }}>复制节点</button>
          <button role="menuitem" onClick={() => { setMenu(null); void props.onDeleteNode(menu.id); }}>删除节点</button>
        </div>
      )}
    </div>
  );
}
