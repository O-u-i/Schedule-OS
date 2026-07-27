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
import { useEffect, useMemo, useRef, useState } from "react";
import type { FolderEdge, FolderMemberNode } from "../types";
import { FolderProjectNode, type FolderFlowNode } from "./FolderProjectNode";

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
  const flow = useReactFlow<FolderFlowNode, Edge>();
  const [flowNodes, setFlowNodes] = useState<FolderFlowNode[]>([]);
  const [shiftPressed, setShiftPressed] = useState(false);
  const [menu, setMenu] = useState<{ id: string; x: number; y: number } | null>(null);
  const selectedId = useRef(props.selectedProjectId);
  selectedId.current = props.selectedProjectId;

  useEffect(() => {
    const down = (event: KeyboardEvent) => event.key === "Shift" && setShiftPressed(true);
    const up = (event: KeyboardEvent) => event.key === "Shift" && setShiftPressed(false);
    const blur = () => setShiftPressed(false);
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", blur);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", blur);
    };
  }, []);

  useEffect(() => {
    setFlowNodes(props.nodes.map((node) => ({
      id: node.projectId,
      type: "folderProject",
      position: { x: node.positionX, y: node.positionY },
      data: { node },
      selected: node.projectId === selectedId.current,
      style: { width: node.width, height: node.height }
    })));
  }, [props.nodes]);

  useEffect(() => {
    setFlowNodes((nodes) => nodes.map((node) => ({
      ...node,
      selected: node.id === props.selectedProjectId
    })));
  }, [props.selectedProjectId]);

  const edges = useMemo<Edge[]>(() => props.edges.map((edge) => ({
    id: edge.id,
    source: edge.sourceProjectId,
    target: edge.targetProjectId,
    label: "先后",
    markerEnd: { type: MarkerType.ArrowClosed, color: "#64748b" },
    style: { stroke: "#64748b", strokeWidth: 1.7 }
  })), [props.edges]);

  const onNodesChange = (changes: NodeChange<FolderFlowNode>[]) => {
    if (props.locked) return;
    setFlowNodes((nodes) => applyNodeChanges(changes, nodes));
    for (const change of changes) {
      if (change.type === "dimensions" && change.resizing === false && change.dimensions) {
        void props.onResizeNode(change.id, change.dimensions.width, change.dimensions.height);
      }
    }
  };

  return (
    <div className="worktree-canvas" onClick={() => setMenu(null)}>
      <div className="worktree-toolbar" role="toolbar" aria-label="文件夹工作树工具">
        <button disabled={props.locked || props.nodes.length === 0} onClick={() => void props.onAutoLayout()}>自动布局</button>
        <button disabled={props.nodes.length === 0} onClick={() => void flow.fitView({ padding: 0.25 })}>居中</button>
        <button
          title={props.locked ? "解除画布锁定" : "锁定节点、缩放和画布位置"}
          aria-pressed={props.locked}
          onClick={() => void props.onLockChange(!props.locked)}
        >
          {props.locked ? "🔒 已锁定" : "🔓 锁定"}
        </button>
        <button disabled={props.locked} onClick={() => void props.onSetHome(flow.getViewport())}>设为归位点</button>
        <button onClick={() => void flow.setViewport(props.homeViewport, { duration: 280 })}>归位</button>
        <span className={`worktree-toolbar__hint ${shiftPressed ? "is-active" : ""}`}>
          {shiftPressed ? "Shift 拖动画布" : "按住 Shift 拖动"}
        </span>
      </div>
      <ReactFlow<FolderFlowNode, Edge>
        nodes={flowNodes}
        edges={edges}
        nodeTypes={nodeTypes}
        onNodesChange={onNodesChange}
        onNodeClick={(_, node) => !props.locked && props.onSelectProject(node.id)}
        onNodeDoubleClick={(_, node) => props.onOpenProject(node.id)}
        onEdgeClick={(_, edge) => !props.locked && props.onSelectEdge(edge.id)}
        onPaneClick={() => {
          props.onSelectProject(null);
          props.onSelectEdge(null);
        }}
        onNodeDragStop={(_, node) => {
          if (!props.locked) void props.onMoveNode(node.id, node.position.x, node.position.y);
        }}
        onConnect={(connection) => {
          if (!props.locked && connection.source && connection.target) void props.onConnect(connection);
        }}
        onNodeContextMenu={(event, node) => {
          if (props.locked) return;
          event.preventDefault();
          props.onSelectProject(node.id);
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
        connectionLineStyle={{ stroke: "#64748b", strokeWidth: 2 }}
      >
        <Background variant={BackgroundVariant.Dots} gap={20} size={1.2} />
        <Controls showInteractive={false} />
        <MiniMap
          pannable={!props.locked}
          zoomable={!props.locked}
          nodeColor={(node) => (node.data as { node?: FolderMemberNode }).node?.customColor ?? "#64748b"}
        />
      </ReactFlow>
      {menu && (
        <div className="worktree-context-menu" style={{ left: menu.x, top: menu.y }} role="menu" onClick={(event) => event.stopPropagation()}>
          <button role="menuitem" onClick={() => props.onOpenProject(menu.id)}>打开项目工作树</button>
          <button role="menuitem" onClick={() => { setMenu(null); void props.onRemoveProject(menu.id); }}>移到未归类</button>
        </div>
      )}
    </div>
  );
}
