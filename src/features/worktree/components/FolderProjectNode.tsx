import { useI18n } from "../../../shared/i18n";
import {
  Handle,
  NodeResizer,
  Position,
  type Node,
  type NodeProps
} from "@xyflow/react";
import type { CSSProperties } from "react";
import type { FolderMemberNode } from "../types";
import { WorkspaceIcon } from "./WorkspaceIcon";

export type FolderFlowNode = Node<{ node: FolderMemberNode; editable?: boolean; onOpen?: () => void }, "folderProject">;

const STATUS_LABEL = {
  active: "进行中",
  paused: "已暂停",
  completed: "已完成"
} as const;

export function FolderProjectNode({ data, selected }: NodeProps<FolderFlowNode>) {
  const { t } = useI18n();
  const node = data.node;
  return (
    <article
      className={`folder-project-node folder-project-node--${node.status} ${selected ? "is-selected" : ""}`}
      style={{ "--folder-node-color": node.customColor } as CSSProperties}
      aria-label={t("{name}，{status}，进度 {progress}%", { name: node.name, status: t(STATUS_LABEL[node.status]), progress: node.currentProgress })}
      title={node.description || node.name}
    >
      <NodeResizer
        isVisible={Boolean(selected && data.editable !== false)}
        minWidth={150}
        minHeight={64}
        maxWidth={520}
        maxHeight={360}
        lineClassName="work-node__resize-line"
        handleClassName="work-node__resize-handle"
      />
      <Handle type="target" position={Position.Left} isConnectable={data.editable !== false} title={t("先后关系入口")}  />
      <header>
        <span>{t(node.projectType === "recurring" ? "周期项目" : "长期项目")}</span>
        <strong>{node.currentProgress}%</strong>
      </header>
      <h3 aria-level={2}>{node.name}</h3>
      <div className="folder-project-node__progress" aria-hidden="true">
        <span style={{ width: `${node.currentProgress}%` }} />
      </div>
      <footer><span>{t(STATUS_LABEL[node.status])}<span className="folder-project-node__compact-progress"> {node.currentProgress}%</span></span>{data.onOpen && <button className="nodrag nopan" onClick={(event) => { event.stopPropagation(); data.onOpen?.(); }} aria-label={t("打开项目 {name}", { name: node.name })}><span>{t("打开项目")}</span><WorkspaceIcon name="arrow-up-right" /></button>}</footer>
      <Handle type="source" position={Position.Right} isConnectable={data.editable !== false} title={t("先后关系出口")}  />
    </article>
  );
}
