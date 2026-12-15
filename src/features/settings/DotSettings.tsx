import { hasDesktopBridge } from "../../infrastructure/platform/runtime";
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { GlideSelect } from "../../shared/components/GlideSelect";
import { toErrorMessage } from "../../shared/errors";
import { useI18n } from "../../shared/i18n";
import { dotSettingsService, type DotChoices } from "./dotSettingsService";

export function DotSettings({ disabled }: { disabled: boolean }) {
  const { t } = useI18n();
  const native = hasDesktopBridge();
  const [choices, setChoices] = useState<DotChoices | null>(null);
  const [scopeId, setScopeId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const run = async (work: () => Promise<DotChoices>) => {
    setBusy(true); setError("");
    try { setChoices(await work()); }
    catch (cause) { setError(toErrorMessage(cause)); }
    finally { setBusy(false); }
  };

  useEffect(() => {
    if (!native) return;
    let active = true;
    void dotSettingsService.read().then(next => { if (active) setChoices(next); })
      .catch(cause => { if (active) setError(toErrorMessage(cause)); });
    return () => { active = false; };
  }, [native]);

  const scope = choices?.scopes.find(item => item.id === scopeId);
  const scopeLink = scope && `${scope.kind === "reference" ? "/plan" : "/work-trees/folders"}/${encodeURIComponent(scope.id.slice(scope.kind.length + 1))}`;
  const blocked = busy || disabled;

  return <section className="settings-card settings-card--stack" aria-labelledby="dot-settings-title">
    <div>
      <h2 id="dot-settings-title">{t("Dot 联动")}</h2>
      <p>{t("Dot 下次查询先读实时日历和临时日程，再展开计划。保存不会唤醒 Dot。")}</p>
    </div>
    {native && <Link className="plan-link" to="/master-timeline">{t("查看主本时间线")}</Link>}
    {error && <p className="plan-inline-error" role="alert">{t(error)}</p>}
    {choices ? <div className="plan-form">
      <label>{t("计划来源")}<GlideSelect ariaLabel={t("计划来源")} value={scope?.id ?? ""} disabled={blocked || !choices.scopes.length} onChange={event => setScopeId(event.target.value)}>
        <option value="" disabled>{t("选择目标大纲卡片或项目文件夹")}</option>
        {choices.scopes.map(item => <option key={item.id} value={item.id}>{item.title}</option>)}
      </GlideSelect></label>
      {scopeLink && <Link className="plan-link" to={scopeLink}>{t("打开所选来源")}</Link>}
      {choices.reference_unavailable && <p role="status">{t("参考大纲暂不可读；仍可打开工作空间文件夹。")}</p>}
      <p className="plan-helper">{t("这个选择只用于打开来源，不限制 Dot 的读取范围。")}</p>
      <label className="plan-confirm"><input type="checkbox" checked={choices.workspace_read} disabled={blocked} onChange={event => {
        const read = event.target.checked;
        void run(() => dotSettingsService.save(read, false));
      }} /><span>{t("允许 Dot 读取日历、临时日程及全部计划")}</span></label>
      <label className="plan-confirm"><input type="checkbox" checked={choices.workspace_write} disabled={blocked || !choices.workspace_read} onChange={event => {
        const write = event.target.checked;
        void run(() => dotSettingsService.save(true, write));
      }} /><span>{t("允许 Dot 在我授权时新增临时日程")}</span></label>
      {choices.legacy_binding && <div className="settings-actions">
        <button type="button" className="button button--ghost" disabled={blocked} onClick={() => void run(dotSettingsService.clear)}>{t("解除旧雅思试点绑定")}</button>
      </div>}
    </div> : native && error ? <button type="button" className="button button--ghost" disabled={blocked} onClick={() => void run(dotSettingsService.read)}>{t("重试读取")}</button> : null}
  </section>;
}
