import { useEffect, useState } from "react";
import { EDGE_RELATIONS, type EdgeRelation, type WorkEdge } from "../types";

const LABELS: Record<EdgeRelation, string> = {
  dependency: "前置依赖",
  sequence: "普通顺序",
  parallel: "并行关系",
  optional: "可选路线",
  merge: "分支汇合",
  reference: "仅参考"
};

interface Props {
  edge: WorkEdge;
  onSave: (relation: EdgeRelation, label: string | null) => Promise<void>;
  onDelete: () => Promise<void>;
}

export function EdgeEditor({ edge, onSave, onDelete }: Props) {
  const [relation, setRelation] = useState(edge.relationType);
  const [label, setLabel] = useState(edge.label ?? "");
  useEffect(() => {
    setRelation(edge.relationType);
    setLabel(edge.label ?? "");
  }, [edge]);
  return (
    <aside className="edge-editor" aria-label="连线详情">
      <span className="eyebrow">连线详情</span>
      <h2>编辑关系</h2>
      <label className="field">
        <span>关系类型</span>
        <select value={relation} onChange={(event) => setRelation(event.target.value as EdgeRelation)}>
          {EDGE_RELATIONS.map((item) => <option key={item} value={item}>{LABELS[item]}</option>)}
        </select>
      </label>
      <label className="field">
        <span>标签（可选）</span>
        <input value={label} onChange={(event) => setLabel(event.target.value)} />
      </label>
      <button className="button button--primary" onClick={() => void onSave(relation, label || null)}>保存关系</button>
      <button className="button button--danger-ghost" onClick={() => void onDelete()}>删除连线</button>
    </aside>
  );
}
