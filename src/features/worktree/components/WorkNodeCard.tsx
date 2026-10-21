import { useI18n } from "../../../shared/i18n";
import { Handle, NodeResizer, Position, type Node, type NodeProps } from "@xyflow/react";
import type { WorkNode } from "../types";
import { workTreeService } from "../workTreeService";

export type WorkFlowNode = Node<{ node: WorkNode; editable?: boolean }, "workNode">;

export function WorkNodeCard({ data, selected }: NodeProps<WorkFlowNode>) {
  const { t } = useI18n();
  const node = data.node;
  const grouping = node.nodeType === "container";
  return (
    <article
      className={`work-node work-node--${node.status} ${grouping ? "work-node--container" : ""} ${node.nodeType === "milestone" ? "work-node--milestone" : ""} ${selected ? "is-selected" : ""}`}
      aria-label={`${node.title}, ${t(grouping ? "分组，不计入进度" : workTreeService.statusLabel(node.status))}`}
      title={node.description || node.title}
    >
      <NodeResizer
        isVisible={Boolean(selected && data.editable !== false)}
        minWidth={140}
        minHeight={64}
        maxWidth={520}
        maxHeight={360}
        lineClassName="work-node__resize-line"
        handleClassName="work-node__resize-handle"
      />
      <Handle type="target" position={Position.Left} isConnectable={data.editable !== false} title={t("连接入口")}  />
      <header>
        <span>{t(grouping ? "分组" : node.nodeType === "milestone" ? "里程碑" : node.isOptional ? "可选行动" : "行动")}</span>
        {!grouping && <strong title={t("进度权重")} >{node.weight}×</strong>}
      </header>
      <h3 aria-level={2}>{node.title}</h3>
      <footer>
        <span className="work-node__status">
          {grouping ? t("不计入进度") : <><i aria-hidden="true">{node.status === "completed" ? "✓" : ""}</i>{t(workTreeService.statusLabel(node.status))}</>}
        </span>
        <span title={node.scheduledDate ? t("已安排到日历") : undefined}>{!grouping && (node.scheduledDate ? node.scheduledDate.slice(5) : node.deadline ? t("截止 {date}", { date: node.deadline.slice(5) }) : "")}</span>
      </footer>
      <Handle type="source" position={Position.Right} isConnectable={data.editable !== false} title={t("连接出口")}  />
    </article>
  );
}
