import { useRef, useState, type ChangeEvent } from "react";
import { useI18n } from "../../shared/i18n";
import { toErrorMessage } from "../../shared/errors";
import { PlanCandidatePreview } from "./PlanCandidatePreview";
import { PlanDialog } from "./PlanEditor";
import { planService } from "./planService";
import { readOperationFile } from "./operationFile";
import { usePlanWorkspace } from "./usePlanWorkspace";
import type { PackagePreview, PlanOperation } from "./types";
import "./planning.css";

export function PlanDataSettings() {
  const { t } = useI18n();
  const { snapshot, catalog, loading, error, reload, readForPreview } = usePlanWorkspace({ loadExchange: true });
  const fileInput = useRef<HTMLInputElement>(null);
  const pendingImport = useRef(false);
  const [preview, setPreview] = useState<PackagePreview | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [exchangeOpen, setExchangeOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState("");
  const [notice, setNotice] = useState("");

  const isHistorical = (item: NonNullable<typeof catalog>["packages"][number]) => item.already_applied || Boolean(snapshot && (item.master_id && item.master_id !== snapshot.master_id || item.base_revision !== undefined && item.base_revision !== snapshot.revision));
  const currentPackages = catalog?.packages.filter(item => !isHistorical(item)) ?? [];
  const historicalPackages = catalog?.packages.filter(isHistorical) ?? [];

  const previewStale = Boolean(preview && (!snapshot || snapshot.revision !== preview.current_revision || (preview.master_id !== undefined && preview.master_id !== snapshot.master_id) || (!preview.already_applied && preview.base_revision !== preview.current_revision)));
  const run = async (work: () => Promise<void>) => {
    setBusy(true); setActionError(""); setNotice("");
    try { await work(); } catch (cause) { setActionError(toErrorMessage(cause)); } finally { setBusy(false); }
  };
  const exportSnapshot = () => void run(async () => {
    const result = await planService.exportSnapshot();
    setNotice(`反馈快照已更新：${String(result.path)}`);
    await reload();
  });
  const importOperations = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file || busy || pendingImport.current) return;
    pendingImport.current = true;
    setBusy(true); setActionError(""); setNotice(""); setPreview(null); setConfirmed(false);
    try {
      const operations: PlanOperation[] = await readOperationFile(file);
      const fresh = await readForPreview();
      setPreview(await planService.previewManual(fresh, file.name, operations));
    } catch (cause) { setActionError(toErrorMessage(cause)); }
    finally { pendingImport.current = false; setBusy(false); }
  };
  const acceptPreview = () => void run(async () => {
    if (!preview || previewStale || !snapshot) return;
    const result = await planService.apply(preview, confirmed);
    setPreview(null);
    setNotice(result.already_applied ? "这份计划包已经采用，未重复生成。" : "变更已保存到主本。");
    if (result.snapshot_stale) setActionError(`主本已保存，但反馈快照尚未更新。${String(result.export_error ?? "请重试导出。")}`);
    await reload();
  });
  const configureExchange = (directory: string) => void run(async () => {
    await planService.configureExchange(directory.trim());
    setExchangeOpen(false); setNotice("交换目录已设置。"); await reload();
  });
  return <aside className="plan-data-settings" aria-label={t("固定时段与计划交换")} aria-busy={loading || busy}>
    <section className="plan-context-section">
      <header><h2>{t("数据状态")}</h2><span className="plan-local-dot">{t("本机")}</span></header>
      {!snapshot && loading ? <p className="plan-helper" role="status">{t("正在读取本机计划主本…")}</p> : snapshot ? <>
        <p className="plan-helper">{t("固定时段 {count} 项；仅用于核对时间冲突，不在此编辑。", { count: snapshot.constraints.filter(item => item.status === "active").length })}</p>
        {snapshot.snapshot_stale && <p className="plan-inline-error" role="status">{t("反馈快照已陈旧")}</p>}
        <p className="plan-revision">{t("主本修订 ")}{snapshot.revision} · {snapshot.master_id.slice(0, 8)}</p>
      </> : <p className="plan-helper">{t("无法读取本机计划数据；请查看错误并重新读取。")}</p>}
    </section>
    {error && <p className="plan-inline-error" role="alert">{t(error)}</p>}
    {actionError && <p className="plan-inline-error" role="alert">{t(actionError)}</p>}
    {notice && <p className="plan-notice" role="status">{t(notice)}</p>}
    {snapshot && <section className="plan-context-section plan-exchange">
      <header><h2>{t("与 Athena 交换")}</h2><span className="plan-local-dot">{t("本机")}</span></header>
      <p className="plan-helper">{t("先预览，再采用。你在平台的修改会进入反馈快照。")}</p>
      <div className="plan-operation-import">
        <button className="plan-button" aria-describedby="operation-import-hint" disabled={busy} onClick={() => fileInput.current?.click()}>{t("预览候选操作文件")}</button>
        <input ref={fileInput} className="sr-only" type="file" aria-hidden="true" tabIndex={-1} accept=".json,application/json" aria-label={t("预览候选操作文件")} aria-describedby="operation-import-hint" disabled={busy} onChange={event => void importOperations(event)} />
        <p id="operation-import-hint" className="plan-caption">{t("只接受操作数组，不是完整计划包。会以最新主本生成预览；没有历史基线，不代表已自动合并，请逐项核对旧值。不会自动采用。")}</p>
      </div>
      <div className="plan-package-list">{currentPackages.map(item => <div className="plan-package" key={item.name}><strong>{item.summary || item.name}</strong>{!item.valid ? <p className="plan-inline-error">{item.error ? t(item.error) : t("计划包无效")}</p> : <button className="plan-link" disabled={busy} onClick={() => void run(async () => { setPreview(await planService.previewFile(item.name)); setConfirmed(false); })}>{t("预览计划包")}</button>}</div>)}{!currentPackages.length && <p className="plan-caption">{t("没有待采用的完整计划包")}</p>}</div>
      {historicalPackages.length > 0 && <div className="plan-package-history"><button className="plan-link" aria-expanded={historyOpen} onClick={() => setHistoryOpen(value => !value)}>{t(historyOpen ? "收起历史计划包（{count}）" : "查看历史计划包（{count}）", { count: historicalPackages.length })}</button>{historyOpen && <div className="plan-package-list">{historicalPackages.map(item => <div className="plan-package" key={item.name}><strong>{item.summary || item.name}</strong><p className="plan-caption">{t(item.already_applied ? "已采用；可预览核对" : "旧基线草案；不会再次采用，请基于最新主本重新生成。")}</p>{item.already_applied && <button className="plan-link" disabled={busy} onClick={() => void run(async () => { setPreview(await planService.previewFile(item.name)); setConfirmed(false); })}>{t("预览已采用的计划包")}</button>}</div>)}</div>}</div>}
      <div className="plan-exchange-actions"><button className="plan-button" disabled={busy || !snapshot.exchange_directory} onClick={exportSnapshot}>{t("导出反馈")}</button><button className="plan-link" disabled={busy} onClick={() => setExchangeOpen(true)}>{t("设置目录")}</button></div>
      <p className="plan-caption plan-break">{snapshot.exchange_directory || t("尚未设置交换目录")}</p>
    </section>}
    {preview && snapshot && <PlanDialog wide title={t("采用变更前确认")} onClose={() => !busy && setPreview(null)}><div className="plan-preview"><h3>{preview.summary}</h3><p className="plan-helper">{t("基线修订 ")}{preview.base_revision}{t(" · 当前修订 ")}{preview.current_revision}</p>{previewStale && <div className="plan-notice plan-notice--error">{t("主本已变化。这份计划已过期，请让 Athena 基于新快照修订，不会静默覆盖。")}</div>}{preview.already_applied && <div className="plan-notice">{t("已采用过此包；再次确认不会重复生成。")}</div>}<PlanCandidatePreview preview={preview} snapshot={snapshot} /><ul className="plan-change-list">{preview.changes.map(change => <li key={`${change.entity}-${change.id}`}><span>{change.entity}</span><strong>{change.label}</strong><details className="plan-field-diff"><summary>{t("查看字段新旧值")}</summary><p>{t("变更前")}</p><pre aria-label={t("变更前")}>{JSON.stringify(change.before ?? null, null, 2)}</pre><p>{t("变更后")}</p><pre aria-label={t("变更后")}>{JSON.stringify(change.after ?? null, null, 2)}</pre></details></li>)}</ul>{preview.risks.length > 0 && <div className="plan-risk-list"><strong>{t("这些变更需要你注意")}</strong><ul>{preview.risks.map(risk => <li key={risk}>{t(risk)}</li>)}</ul></div>}{preview.requires_confirmation && <label className="plan-confirm"><input type="checkbox" checked={confirmed} onChange={event => setConfirmed(event.target.checked)} /><span>{t("我已核对字段新旧值，确认目标、实际状态、硬截止或重要承诺变更")}</span></label>}<footer><button className="plan-button" disabled={busy} onClick={() => setPreview(null)}>{t("暂不采用")}</button><button className="plan-button plan-button--primary" onClick={acceptPreview} disabled={busy || preview.already_applied || previewStale || preview.requires_confirmation && !confirmed}>{busy ? t("正在保存…") : t(preview.already_applied ? "已采用" : "采用到主本")}</button></footer></div></PlanDialog>}
    {exchangeOpen && snapshot && <PlanDialog title={t("本地交换目录")} onClose={() => setExchangeOpen(false)}><form className="plan-form" onSubmit={event => { event.preventDefault(); configureExchange(String(new FormData(event.currentTarget).get("directory") ?? "")); }}><p className="plan-helper">{t("指定你授权的绝对目录。Athena 只在此放入完整计划包，平台负责读取和保存业务主本。")}</p><label>{t("目录路径")}<input name="directory" required defaultValue={snapshot.exchange_directory ?? ""} placeholder={t("完整本地目录路径")} /></label><footer><button type="button" className="plan-button" onClick={() => setExchangeOpen(false)}>{t("取消")}</button><button className="plan-button plan-button--primary" disabled={busy}>{t("保存目录")}</button></footer></form></PlanDialog>}
  </aside>;
}
