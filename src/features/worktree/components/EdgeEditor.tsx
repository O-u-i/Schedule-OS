import { useI18n } from "../../../shared/i18n";
import { useEffect, useState } from "react";
import { EDGE_RELATIONS, type EdgeRelation, type WorkEdge } from "../types";
import { toErrorMessage } from "../../../shared/errors";
import { WorkspaceIcon } from "./WorkspaceIcon";
import { GlideSelect } from "../../../shared/components/GlideSelect";
const LABELS: Record<EdgeRelation, string> = {
 dependency:"前置依赖", sequence:"普通顺序", parallel:"并行关系", optional:"可选路线", merge:"分支汇合", reference:"仅参考"
};
interface Props {
 edge: WorkEdge;
 onSave: (relation:EdgeRelation,label:string|null)=>Promise<void>;
 onDelete: ()=>Promise<void>;
 onClose?:()=>void;
 onDirtyChange?:(dirty:boolean)=>void;
 disabled?:boolean;
}
const signature=(edge:Pick<WorkEdge,"relationType"|"label">)=>JSON.stringify([edge.relationType,edge.label??""]);
export function EdgeEditor({edge,onSave,onDelete,onClose,onDirtyChange,disabled}:Props) {
  const { t } = useI18n();
 const [editor,setEditor]=useState({id:edge.id,relation:edge.relationType,label:edge.label??"",baseline:signature(edge),conflict:false});
 const [error,setError]=useState(""); const [saving,setSaving]=useState(false);
 const dirty=JSON.stringify([editor.relation,editor.label])!==editor.baseline;
 useEffect(()=>{
  setEditor(current=>{
   if(current.id===edge.id && JSON.stringify([current.relation,current.label])!==current.baseline)
    return {...current,conflict:current.baseline!==signature(edge)};
   return {id:edge.id,relation:edge.relationType,label:edge.label??"",baseline:signature(edge),conflict:false};
  });
 },[edge]);
 useEffect(()=>{onDirtyChange?.(dirty);},[dirty,onDirtyChange]);
 const perform=async(action:()=>Promise<void>,save=false)=>{
  setError("");setSaving(true);
  try {await action();if(save)setEditor(current=>({...current,baseline:JSON.stringify([current.relation,current.label]),conflict:false}));}
  catch(cause){setError(toErrorMessage(cause));}finally{setSaving(false);}
 };
 return <aside className="edge-editor" aria-label={t("连线详情")}>
  <header className="workspace-inspector__header"><span>{t("关系检查器")}</span>{onClose&&<button className="workspace-icon-button" aria-label={t("关闭详情")} onClick={onClose}><WorkspaceIcon name="close"/></button>}</header>
  <form className="form" onSubmit={event=>{event.preventDefault();void perform(()=>onSave(editor.relation,editor.label||null),true);}}>
   <span className="eyebrow">{t("连线详情")}</span><h2>{t("编辑关系")}</h2>
   <label className="field"><span>{t("关系类型")}</span><GlideSelect ariaLabel={t("关系类型")} value={editor.relation} disabled={disabled||saving} onChange={event=>setEditor({...editor,relation:event.target.value as EdgeRelation})}>
    {EDGE_RELATIONS.map(item=><option key={item} value={item}>{t(LABELS[item])}</option>)}
   </GlideSelect></label>
   <label className="field"><span>{t("标签（可选）")}</span><input value={editor.label} disabled={disabled||saving} onChange={event=>setEditor({...editor,label:event.target.value})}/></label>
   {error&&<div className="state-card state-card--error" role="alert">{t(error)}</div>}
   {editor.conflict&&<div className="state-card" role="alert">{t("此关系已在其他位置更新。草稿已保留。")}<button type="button" className="button button--soft" onClick={()=>setEditor({id:edge.id,relation:edge.relationType,label:edge.label??"",baseline:signature(edge),conflict:false})}>{t("读取最新内容")}</button>
   </div>}
   <button className="button button--primary" disabled={disabled||saving||editor.conflict}>{t("保存关系")}</button>
   <button type="button" className="button button--danger-ghost" disabled={disabled||saving} onClick={()=>void perform(onDelete)}>{t("删除连线")}</button>
  </form>
 </aside>;
}
