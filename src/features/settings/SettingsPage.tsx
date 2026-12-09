import { useI18n } from "../../shared/i18n";
import { useEffect, useState } from "react";
import { autostartService } from "../../infrastructure/platform/autostartService";
import { backupService } from "../../infrastructure/platform/backupService";
import { windowService } from "../../infrastructure/platform/windowService";
import { toErrorMessage } from "../../shared/errors";
import { settingsService } from "./settingsService";
import { PlanDataSettings } from "../planning/PlanDataSettings";
import { GlideSelect } from "../../shared/components/GlideSelect";
import { ArchivedProjectsPanel } from "./ArchivedProjectsPanel";
import { DotSettings } from "./DotSettings";
import { version } from "../../../package.json";

export function SettingsPage() {
  const { t, locale, setLocale } = useI18n();
  const [autostart, setAutostart] = useState<boolean | null>(null);
  const [animations, setAnimations] = useState<boolean | null>(null);
  const [busy, setBusy] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const backupLabels = {
    exportTitle: t("导出 Personal Schedule OS 数据包"),
    restoreTitle: t("选择 Personal Schedule OS 数据包或旧版备份"),
    packageName: t("Personal Schedule OS 数据包"),
    legacyName: t("旧版 SQLite 备份")
  };

  useEffect(() => {
    Promise.all([
      autostartService.getEnabled().then(setAutostart),
      settingsService.getAnimationsEnabled().then(setAnimations)
    ]).catch((cause) => setError(toErrorMessage(cause)));
  }, []);

  const run = async (name: string, action: () => Promise<void>, success = "") => {
    setBusy(name);
    setError("");
    setMessage("");
    try {
      await action();
      if (success) setMessage(success);
    } catch (cause) {
      setError(toErrorMessage(cause));
    } finally {
      setBusy("");
    }
  };

  const restore = async () => {
    setError("");
    setMessage("");
    try {
      const source = await backupService.chooseRestoreFile(backupLabels);
      if (!source) return;
      if (!window.confirm(t("恢复会替换包内覆盖的本地数据。应用会先保存数据库安全副本，恢复成功后刷新窗口。确定继续吗？"))) return;
      setBusy("restore");
      await backupService.validateAndRestore(source);
      setMessage("数据包已恢复。");
    } catch (cause) {
      setError(toErrorMessage(cause));
    } finally {
      setBusy("");
    }
  };

  const exportData = async () => {
    setBusy("export");
    setError("");
    setMessage("");
    try {
      const created = await backupService.createDataPackage(backupLabels);
      if (created) setMessage("数据压缩包已安全导出。");
    } catch (cause) {
      setError(toErrorMessage(cause));
    } finally {
      setBusy("");
    }
  };

  return (
    <div className="page page--narrow">
      <header className="page-header">
        <div>
          <span className="eyebrow">{t("设置")} · v{version}</span>
          <h1>{t("让你的项目节奏稳定运行")}</h1>
          <p>{t("管理桌面缩略窗、开机启动、动效和本地数据安全。")}</p>
        </div>
      </header>
      {error && <div className="state-card state-card--error" role="alert">{t(error)}</div>}
      {message && <div className="state-card state-card--success">{t(message)}</div>}

      <section className="settings-card"><div><h2>{t("界面语言")}</h2><p>{t("中文优先，可随时切换；不会修改你的项目内容。")}</p></div><GlideSelect className="settings-locale-select" ariaLabel={t("界面语言")} value={locale} onChange={(event) => setLocale(event.target.value === "en" ? "en" : "zh-CN")}><option value="zh-CN">{t("简体中文")}</option><option value="en">{t("英语")}</option></GlideSelect></section>

      <section className="settings-card">
        <div>
          <h2>{t("桌面缩略窗")}</h2>
          <p>{t("显示今日安排并快速填写实际进度。关闭主窗口后仍可从托盘重新打开。")}</p>
        </div>
        <button className="button button--primary" disabled={Boolean(busy)} onClick={() => void run("widget", () => windowService.showWidget(), "桌面缩略窗已打开。") }>
          {t("打开缩略窗")}</button>
      </section>

      <section className="settings-card">
        <div>
          <h2>{t("Windows 开机启动")}</h2>
          <p>{t("登录后仅显示桌面缩略窗，完整主窗口保持隐藏。")}</p>
        </div>
        <button
          role="switch"
          aria-checked={Boolean(autostart)}
          className={`switch ${autostart ? "is-on" : ""}`}
          disabled={autostart === null || Boolean(busy)}
          onClick={() => {
            if (autostart === null) return;
            const next = !autostart;
            void run("autostart", async () => {
              await autostartService.setEnabled(next);
              setAutostart(next);
            });
          }}
        >
          <span />
          {autostart ? t("已开启") : t("已关闭")}
        </button>
      </section>

      <section className="settings-card">
        <div>
          <h2>{t("轻量进度动画")}</h2>
          <p>{t("项目实际进度变化时平滑过渡；系统“减少动态效果”设置始终优先。")}</p>
        </div>
        <button
          role="switch"
          aria-checked={Boolean(animations)}
          className={`switch ${animations ? "is-on" : ""}`}
          disabled={animations === null || Boolean(busy)}
          onClick={() => {
            if (animations === null) return;
            const next = !animations;
            void run("animations", async () => {
              await settingsService.setAnimationsEnabled(next);
              setAnimations(next);
            });
          }}
        >
          <span />
          {animations ? t("已开启") : t("已关闭")}
        </button>
      </section>

      <section className="settings-card settings-card--stack">
        <div>
          <h2>{t("数据迁移与恢复")}</h2>
          <p>{t("ZIP 数据包包含项目和画布、日历和实际记录、每周作息模板、参考大纲和排期快照，以及参考审阅和文件夹折叠状态。")}</p>
        </div>
        <div className="settings-actions">
          <button
            className="button button--primary"
            disabled={Boolean(busy)}
            onClick={() => void exportData()}
          >
            {busy === "export" ? t("正在导出…") : t("导出数据压缩包")}
          </button>
          <button className="button button--ghost" disabled={Boolean(busy)} onClick={() => void restore()}>
            {busy === "restore" ? t("正在校验并恢复…") : t("从数据包恢复")}
          </button>
        </div>
      </section>

      <PlanDataSettings />

      <DotSettings disabled={Boolean(busy)} />

      <ArchivedProjectsPanel disabled={Boolean(busy)} />

      <section className="settings-note">
        <strong>{t("本地优先")}</strong>
        <p>{t("所有数据只保存在这台电脑和你选择的备份位置，不会上传到网络。")}</p>
      </section>
    </div>
  );
}
