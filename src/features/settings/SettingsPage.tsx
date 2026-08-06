import { useEffect, useState } from "react";
import { autostartService } from "../../infrastructure/platform/autostartService";
import { backupService } from "../../infrastructure/platform/backupService";
import { windowService } from "../../infrastructure/platform/windowService";
import { toErrorMessage } from "../../shared/errors";
import { settingsService } from "./settingsService";

export function SettingsPage() {
  const [autostart, setAutostart] = useState<boolean | null>(null);
  const [animations, setAnimations] = useState<boolean | null>(null);
  const [busy, setBusy] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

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
      const source = await backupService.chooseRestoreFile();
      if (!source) return;
      if (!window.confirm("恢复会替换当前项目、安排、文件夹和工作树。应用会先创建安全副本，然后重新启动。确定继续吗？")) return;
      setBusy("restore");
      await backupService.validateAndRestore(source);
    } catch (cause) {
      setError(toErrorMessage(cause));
      setBusy("");
    }
  };

  const exportData = async () => {
    setBusy("export");
    setError("");
    setMessage("");
    try {
      const created = await backupService.createDataPackage();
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
          <span className="eyebrow">设置</span>
          <h1>让你的项目节奏稳定运行</h1>
          <p>管理桌面缩略窗、开机启动、动效和本地数据安全。</p>
        </div>
      </header>
      {error && <div className="state-card state-card--error" role="alert">{error}</div>}
      {message && <div className="state-card state-card--success">{message}</div>}

      <section className="settings-card">
        <div>
          <h2>桌面缩略窗</h2>
          <p>显示今日安排并快速填写实际进度。关闭主窗口后仍可从托盘重新打开。</p>
        </div>
        <button className="button button--primary" onClick={() => void windowService.showWidget()}>
          打开缩略窗
        </button>
      </section>

      <section className="settings-card">
        <div>
          <h2>Windows 开机启动</h2>
          <p>登录后仅显示桌面缩略窗，完整主窗口保持隐藏。</p>
        </div>
        <button
          role="switch"
          aria-checked={Boolean(autostart)}
          className={`switch ${autostart ? "is-on" : ""}`}
          disabled={autostart === null || busy === "autostart"}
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
          {autostart ? "已开启" : "已关闭"}
        </button>
      </section>

      <section className="settings-card">
        <div>
          <h2>轻量进度动画</h2>
          <p>项目实际进度变化时平滑过渡；系统“减少动态效果”设置始终优先。</p>
        </div>
        <button
          role="switch"
          aria-checked={Boolean(animations)}
          className={`switch ${animations ? "is-on" : ""}`}
          disabled={animations === null || busy === "animations"}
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
          {animations ? "已开启" : "已关闭"}
        </button>
      </section>

      <section className="settings-card settings-card--stack">
        <div>
          <h2>数据迁移与恢复</h2>
          <p>导出的 ZIP 数据包包含项目、安排、进度历史、文件夹、节点、连线、画布位置和界面折叠状态。包内文件均在同一级目录，可直接带到另一台电脑恢复。</p>
        </div>
        <div className="settings-actions">
          <button
            className="button button--primary"
            disabled={Boolean(busy)}
            onClick={() => void exportData()}
          >
            {busy === "export" ? "正在导出…" : "导出数据压缩包"}
          </button>
          <button className="button button--ghost" disabled={Boolean(busy)} onClick={() => void restore()}>
            {busy === "restore" ? "正在校验并恢复…" : "从数据包恢复"}
          </button>
        </div>
      </section>

      <section className="settings-note">
        <strong>本地优先</strong>
        <p>所有数据只保存在这台电脑和你选择的备份位置，不会上传到网络。</p>
      </section>
    </div>
  );
}
