import { Handle, NodeResizer, Position, type Node, type NodeProps } from "@xyflow/react";
import type { WorkNode } from "../types";
import { workTreeService } from "../workTreeService";

export type WorkFlowNode = Node<{ node: WorkNode }, "workNode">;

export function WorkNodeCard({ data, selected }: NodeProps<WorkFlowNode>) {
  const node = data.node;
  return (
    <article
      className={`work-node work-node--${node.status} ${selected ? "is-selected" : ""}`}
      aria-label={`${node.title}，${workTreeService.statusLabel(node.status)}`}
      tabIndex={0}
    >
      <NodeResizer
        isVisible={selected}
        minWidth={140}
        minHeight={64}
        maxWidth={520}
        maxHeight={360}
        lineClassName="work-node__resize-line"
        handleClassName="work-node__resize-handle"
      />
      <Handle type="target" position={Position.Left} aria-label="连接入口" />
      <header>
        <span>{node.nodeType === "milestone" ? "里程碑" : node.isOptional ? "可选" : "节点"}</span>
        <strong>{node.weight}×</strong>
      </header>
      <h3>{node.title}</h3>
      <footer>
        <span className="work-node__status">
          {node.status === "completed" ? "✓ " : ""}
          {workTreeService.statusLabel(node.status)}
        </span>
        <span>{node.scheduledDate ? `📅 ${node.scheduledDate}` : node.deadline ? `截止 ${node.deadline}` : ""}</span>
      </footer>
      <Handle type="source" position={Position.Right} aria-label="连接出口" />
    </article>
  );
}
