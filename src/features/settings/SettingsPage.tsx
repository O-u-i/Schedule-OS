import { useEffect, useState } from "react";
import { autostartService } from "../../infrastructure/platform/autostartService";
import { backupService } from "../../infrastructure/platform/backupService";
import { toErrorMessage } from "../../shared/errors";

export function SettingsPage() {
  const [autostart, setAutostart] = useState<boolean | null>(null);
  const [busy, setBusy] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    autostartService
      .getEnabled()
      .then(setAutostart)
      .catch((cause) => setError(toErrorMessage(cause)));
  }, []);

  const toggleAutostart = async () => {
    if (autostart === null) return;
    setBusy("autostart");
    setError("");
    try {
      await autostartService.setEnabled(!autostart);
      setAutostart(!autostart);
    } catch (cause) {
      setError(toErrorMessage(cause));
    } finally {
      setBusy("");
    }
  };

  const backup = async () => {
    setBusy("backup");
    setError("");
    setMessage("");
    try {
      if (await backupService.createBackup()) {
        setMessage("备份已安全保存。");
      }
    } catch (cause) {
      setError(toErrorMessage(cause));
    } finally {
      setBusy("");
    }
  };

  const restore = async () => {
    setError("");
    setMessage("");
    const source = await backupService.chooseRestoreFile();
    if (!source) return;
    if (
      !window.confirm(
        "恢复将用备份替换当前任务和项目。应用会先保留恢复前副本，然后自动重启。确定继续吗？"
      )
    ) {
      return;
    }
    setBusy("restore");
    try {
      await backupService.validateAndRestore(source);
    } catch (cause) {
      setError(toErrorMessage(cause));
      setBusy("");
    }
  };

  return (
    <div className="page page--narrow">
      <header className="page-header">
        <div>
          <span className="eyebrow">设置</span>
          <h1>让日程系统保持可靠</h1>
          <p>管理 Windows 启动行为，并为本地数据保留可恢复副本。</p>
        </div>
      </header>

      {error && <div className="state-card state-card--error">{error}</div>}
      {message && <div className="state-card state-card--success">{message}</div>}

      <section className="settings-card">
        <div>
          <h2>Windows 开机启动</h2>
          <p>登录 Windows 后自动打开今日视图。首次运行默认开启。</p>
        </div>
        <button
          role="switch"
          aria-checked={Boolean(autostart)}
          className={`switch ${autostart ? "is-on" : ""}`}
          disabled={autostart === null || busy === "autostart"}
          onClick={() => void toggleAutostart()}
        >
          <span />
          {autostart ? "已开启" : "已关闭"}
        </button>
      </section>

      <section className="settings-card settings-card--stack">
        <div>
          <h2>数据备份与恢复</h2>
          <p>
            备份包含全部任务和项目。恢复前会检查 SQLite 完整性和数据库版本，并保留当前数据的安全副本。
          </p>
        </div>
        <div className="settings-actions">
          <button
            className="button button--primary"
            disabled={Boolean(busy)}
            onClick={() => void backup()}
          >
            {busy === "backup" ? "正在备份…" : "创建备份"}
          </button>
          <button
            className="button button--ghost"
            disabled={Boolean(busy)}
            onClick={() => void restore()}
          >
            {busy === "restore" ? "正在校验并恢复…" : "从备份恢复"}
          </button>
        </div>
      </section>

      <section className="settings-note">
        <strong>本地优先</strong>
        <p>所有数据仅保存在这台电脑和你选择的备份位置，不会上传到网络。</p>
      </section>
    </div>
  );
}

