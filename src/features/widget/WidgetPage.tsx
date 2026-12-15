import { useI18n } from "../../shared/i18n";
import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import type { ProjectSchedule } from "../schedule/domain";
import { scheduleService } from "../schedule/scheduleService";
import { subscribeDataChanged } from "../../infrastructure/events/dataChangeBus";
import { windowService } from "../../infrastructure/platform/windowService";
import { todayKey } from "../../shared/dates";
import { toErrorMessage } from "../../shared/errors";

export function WidgetPage() {
  const { t, locale, setLocale } = useI18n();
  const [schedules, setSchedules] = useState<ProjectSchedule[]>([]);
  const [alwaysOnTop, setAlwaysOnTop] = useState(true);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [windowError, setWindowError] = useState("");
  const request = useRef<symbol | null>(null);
  const topRef = useRef(alwaysOnTop);
  topRef.current = alwaysOnTop;

  const reload = useCallback(async () => {
    const current = Symbol();
    request.current = current;
    try {
      const items = await scheduleService.listToday(todayKey());
      if (current !== request.current) return;
      setSchedules(items);
      setError("");
    } catch (cause) {
      if (current === request.current) setError(toErrorMessage(cause));
    }
  }, []);

  useEffect(() => {
    let active = true;
    const cleanups: (() => void)[] = [];
    const track = (cleanup: () => void) => {
      if (active) cleanups.push(cleanup);
      else cleanup();
    };
    const report = (cause: unknown) => { if (active) setWindowError(toErrorMessage(cause)); };
    void windowService.restoreWidget().then(async (state) => {
      if (!active) return;
      setAlwaysOnTop(state.alwaysOnTop);
      track(await windowService.watchWidgetState(() => topRef.current, report));
    }).catch(report);
    void subscribeDataChanged(({ entity }) => {
      if (active && entity !== "settings" && entity !== "folder") void reload();
    }).then(track).catch(report);
    void reload();
    return () => {
      active = false;
      request.current = null;
      for (const cleanup of cleanups) cleanup();
    };
  }, [reload]);

  const submit = async (schedule: ProjectSchedule) => {
    setBusy(schedule.id);
    try {
      const nodes = await scheduleService.listProjectNodes(schedule.projectId);
      const targetIds = new Set(schedule.targetNodeIds);
      await scheduleService.submitActual(
        schedule.id,
        schedule.scheduledDate,
        Object.fromEntries(nodes.map((node) => [
          node.id,
          targetIds.has(node.id) ? "completed" : node.status
        ]))
      );
      await reload();
    } catch (cause) {
      setError(toErrorMessage(cause));
    } finally {
      setBusy("");
    }
  };

  const toggleTop = async () => {
    const next = !alwaysOnTop;
    try {
      await windowService.setWidgetAlwaysOnTop(next);
      setAlwaysOnTop(next);
    } catch (cause) {
      setError(toErrorMessage(cause));
    }
  };

  return (
    <div className="widget-shell">
      <header
        className="widget-header"
        data-tauri-drag-region
        onMouseDown={(event) => {
          if (event.button === 0 && event.detail === 2) void windowService.openMain();
        }}
      >
        <div data-tauri-drag-region>
          <strong data-tauri-drag-region>{t("今日推进")}</strong>
          <span data-tauri-drag-region>{schedules.length} {t(" 项安排")}</span>
        </div>
        <div className="widget-actions">
          <button className="widget-icon" aria-label={t("切换界面语言")} title={t("切换界面语言")} onClick={() => setLocale(locale === "en" ? "zh-CN" : "en")}><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true"><circle cx="12" cy="12" r="9" /><ellipse cx="12" cy="12" rx="4" ry="9" /><path d="M3 12h18" /></svg></button>
          <button
            className={`widget-icon ${alwaysOnTop ? "is-active" : ""}`}
            onClick={() => void toggleTop()}
            aria-label={alwaysOnTop ? t("取消始终置顶") : t("始终置顶")}
            title={alwaysOnTop ? t("已置顶") : t("置顶")}
          >
            ◆
          </button>
          <button className="widget-icon" onClick={() => void windowService.openMain()} aria-label={t("打开主窗口")}>↗</button>
          <button className="widget-icon" onClick={() => void windowService.hideWidget()} aria-label={t("隐藏")}>×</button>
        </div>
      </header>
      {(error || windowError) && <div className="widget-error" role="alert">{t(error || windowError)}</div>}
      <main className="widget-list">
        {schedules.length === 0 && (
          <div className="widget-empty">
            <strong>{t("今天没有安排")}</strong>
            <button onClick={() => void windowService.openMain()}>{t("打开安排页")}</button>
          </div>
        )}
        {schedules.map((schedule) => (
          <article
            key={schedule.id}
            className={`widget-item widget-item--${schedule.projectColor}`}
            style={{ "--project-color": schedule.projectColor } as CSSProperties}
          >
            <div className="widget-item__heading">
              <strong>{schedule.workNodeTitle ?? schedule.projectName}</strong>
              <span>{t("目标 ")}{schedule.targetNodeIds.length} {t(" 个节点")}</span>
            </div>
            <div className="widget-item__submit">
              <button disabled={busy === schedule.id} onClick={() => void submit(schedule)}>
                {busy === schedule.id ? "…" : schedule.status === "submitted" ? t("重提目标节点") : t("完成目标节点")}
              </button>
            </div>
          </article>
        ))}
      </main>
    </div>
  );
}
