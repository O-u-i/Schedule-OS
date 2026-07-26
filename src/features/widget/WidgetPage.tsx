import { useCallback, useEffect, useRef, useState } from "react";
import type { ProjectSchedule } from "../schedule/domain";
import { scheduleService } from "../schedule/scheduleService";
import { subscribeDataChanged } from "../../infrastructure/events/dataChangeBus";
import { windowService } from "../../infrastructure/platform/windowService";
import { todayKey } from "../../shared/dates";
import { toErrorMessage } from "../../shared/errors";

export function WidgetPage() {
  const [schedules, setSchedules] = useState<ProjectSchedule[]>([]);
  const [actuals, setActuals] = useState<Record<string, string>>({});
  const [alwaysOnTop, setAlwaysOnTop] = useState(true);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const topRef = useRef(alwaysOnTop);
  topRef.current = alwaysOnTop;

  const reload = useCallback(async () => {
    try {
      const items = await scheduleService.listToday(todayKey());
      setSchedules(items);
      setActuals((current) => {
        const next = { ...current };
        for (const item of items) {
          if (!(item.id in next)) next[item.id] = String(item.actualProgress ?? item.targetProgress);
        }
        return next;
      });
      setError("");
    } catch (cause) {
      setError(toErrorMessage(cause));
    }
  }, []);

  useEffect(() => {
    let cleanupState: () => void = () => {};
    let cleanupEvents: () => void = () => {};
    void windowService.restoreWidget().then((state) => {
      setAlwaysOnTop(state.alwaysOnTop);
      return windowService.watchWidgetState(() => topRef.current);
    }).then((cleanup) => {
      cleanupState = cleanup;
    }).catch((cause) => setError(toErrorMessage(cause)));
    void subscribeDataChanged(() => void reload()).then((cleanup) => {
      cleanupEvents = cleanup;
    });
    void reload();
    return () => {
      cleanupState();
      cleanupEvents();
    };
  }, [reload]);

  const submit = async (schedule: ProjectSchedule) => {
    setBusy(schedule.id);
    try {
      await scheduleService.submitActual(
        schedule.id,
        schedule.scheduledDate,
        Number(actuals[schedule.id])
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
          <strong data-tauri-drag-region>今日推进</strong>
          <span data-tauri-drag-region>{schedules.length} 项安排</span>
        </div>
        <div className="widget-actions">
          <button
            className={`widget-icon ${alwaysOnTop ? "is-active" : ""}`}
            onClick={() => void toggleTop()}
            aria-label={alwaysOnTop ? "取消始终置顶" : "始终置顶"}
            title={alwaysOnTop ? "已置顶" : "置顶"}
          >
            ◆
          </button>
          <button className="widget-icon" onClick={() => void windowService.openMain()} aria-label="打开主窗口">↗</button>
          <button className="widget-icon" onClick={() => void windowService.hideWidget()} aria-label="隐藏">×</button>
        </div>
      </header>
      {error && <div className="widget-error" role="alert">{error}</div>}
      <main className="widget-list">
        {schedules.length === 0 && (
          <div className="widget-empty">
            <strong>今天没有安排</strong>
            <button onClick={() => void windowService.openMain()}>打开安排页</button>
          </div>
        )}
        {schedules.map((schedule) => (
          <article key={schedule.id} className={`widget-item widget-item--${schedule.projectColor}`}>
            <div className="widget-item__heading">
              <strong>{schedule.projectName}</strong>
              <span>{schedule.startProgress}% → {schedule.targetProgress}%</span>
            </div>
            <div className="widget-item__submit">
              <input
                aria-label={`${schedule.projectName}实际进度`}
                type="number"
                min={0}
                max={100}
                value={actuals[schedule.id] ?? ""}
                onChange={(event) =>
                  setActuals({ ...actuals, [schedule.id]: event.target.value })
                }
              />
              <span>%</span>
              <button disabled={busy === schedule.id} onClick={() => void submit(schedule)}>
                {busy === schedule.id ? "…" : schedule.status === "submitted" ? "更新" : "完成"}
              </button>
            </div>
          </article>
        ))}
      </main>
    </div>
  );
}
