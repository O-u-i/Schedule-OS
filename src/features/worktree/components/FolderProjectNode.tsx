import {
  Handle,
  NodeResizer,
  Position,
  type Node,
  type NodeProps
} from "@xyflow/react";
import type { CSSProperties } from "react";
import type { FolderMemberNode } from "../types";

export type FolderFlowNode = Node<{ node: FolderMemberNode }, "folderProject">;

const STATUS_LABEL = {
  active: "进行中",
  paused: "已暂停",
  completed: "已完成"
} as const;

export function FolderProjectNode({ data, selected }: NodeProps<FolderFlowNode>) {
  const node = data.node;
  return (
    <article
      className={`folder-project-node folder-project-node--${node.status} ${selected ? "is-selected" : ""}`}
      style={{ "--folder-node-color": node.customColor } as CSSProperties}
      aria-label={`${node.name}，${STATUS_LABEL[node.status]}，进度 ${node.currentProgress}%`}
      tabIndex={0}
    >
      <NodeResizer
        isVisible={selected}
        minWidth={150}
        minHeight={64}
        maxWidth={520}
        maxHeight={360}
        lineClassName="work-node__resize-line"
        handleClassName="work-node__resize-handle"
      />
      <Handle type="target" position={Position.Left} aria-label="先后关系入口" />
      <header>
        <span>{node.projectType === "recurring" ? "周期项目" : "长期项目"}</span>
        <strong>{node.currentProgress}%</strong>
      </header>
      <h3>{node.name}</h3>
      <div className="folder-project-node__progress" aria-hidden="true">
        <span style={{ width: `${node.currentProgress}%` }} />
      </div>
      <footer>{STATUS_LABEL[node.status]} · 双击进入项目工作树</footer>
      <Handle type="source" position={Position.Right} aria-label="先后关系出口" />
    </article>
  );
}
