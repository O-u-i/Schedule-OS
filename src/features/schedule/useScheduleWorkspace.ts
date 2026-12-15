import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { subscribeDataChanged } from "../../infrastructure/events/dataChangeBus";
import { monthGrid, parseLocalDate, shiftMonth, todayKey, toLocalDateKey } from "../../shared/dates";
import { agendaLocation } from "../routine/agendaNavigation";
import { toErrorMessage } from "../../shared/errors";
import { useI18n } from "../../shared/i18n";
import { groupByScheduledDate, type ProjectSchedule } from "./domain";
import { scheduleService } from "./scheduleService";

// Existing storage uses four-digit civil dates. Reserve the adjacent year for
// the six-week grid and avoid Date's special handling of years 0–99.
const MIN_YEAR = 1900;
const MAX_YEAR = 9998;
const EMPTY_SCHEDULES: ProjectSchedule[] = [];
const validMonth = (year: number, month: number) => Number.isInteger(year) && year >= MIN_YEAR && year <= MAX_YEAR && Number.isInteger(month) && month >= 1 && month <= 12;
function monthDate(year: number, month: number, day = 1) {
  const date = new Date(0);
  date.setHours(0, 0, 0, 0);
  date.setFullYear(year, month - 1, day);
  return date;
}
function selectedInMonth(value: string, year: number, month: number) {
  const lastDay = monthDate(year, month + 1, 0).getDate();
  return toLocalDateKey(monthDate(year, month, Math.min(Number(value.slice(-2)) || 1, lastDay)));
}

export function useScheduleWorkspace() {
  const { locale } = useI18n();
  const [navigation, setNavigation] = useState(() => { const initial = agendaLocation(); return { anchor: parseLocalDate(initial.date), selectedDate: initial.date }; });
  const { anchor, selectedDate } = navigation;
  const range = useMemo(() => monthGrid(anchor, locale), [anchor, locale]);
  const rangeKey = `${range.start}/${range.end}`;
  const activeRange = useRef(rangeKey);
  activeRange.current = rangeKey;
  const requestId = useRef(0);
  const pendingFrame = useRef<number | null>(null);
  const cancelRefresh = useCallback(() => {
    if (pendingFrame.current === null) return;
    cancelAnimationFrame(pendingFrame.current);
    pendingFrame.current = null;
  }, []);
  const alive = useRef(true);
  const [subscriptionError, setSubscriptionError] = useState("");
  const [subscriptionAttempt, setSubscriptionAttempt] = useState(0);
  const [result, setResult] = useState<{ key: string; schedules: ProjectSchedule[]; loading: boolean; error: string }>({ key: "", schedules: [], loading: true, error: "" });
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  useEffect(() => {
    const openRequestedDate = () => {
      if (!window.location.hash.startsWith("#/calendar?")) return;
      const { date } = agendaLocation("");
      if (date) setNavigation(previous => previous.selectedDate === date &&
        toLocalDateKey(previous.anchor).slice(0, 7) === date.slice(0, 7) ? previous : { anchor: parseLocalDate(date), selectedDate: date });
    };
    window.addEventListener("hashchange", openRequestedDate);
    return () => window.removeEventListener("hashchange", openRequestedDate);
  }, []);

  const reload = useCallback(async () => {
    if (!alive.current || activeRange.current !== rangeKey) return;
    cancelRefresh();
    const request = ++requestId.current;
    const current = () => alive.current && request === requestId.current && activeRange.current === rangeKey;
    setResult((previous) => ({ ...previous, loading: previous.key !== rangeKey, error: "" }));
    try {
      const schedules = await scheduleService.listRange(range.start, range.end);
      if (current()) setResult({ key: rangeKey, schedules, loading: false, error: "" });
    } catch (cause) {
      if (current()) setResult({ key: rangeKey, schedules: [], loading: false, error: toErrorMessage(cause) });
    }
  }, [cancelRefresh, range.end, range.start, rangeKey]);

  useEffect(() => { void reload(); }, [reload]);
  useEffect(() => {
    let disposed = false;
    let unlisten: () => void = () => {};
    void subscribeDataChanged(({ entity }) => {
      if (disposed || activeRange.current !== rangeKey || entity === "settings" || entity === "folder") return;
      // A single submission publishes schedule, worktree and progress. Invalidate
      // stale results now, but let an explicit post-save reload take precedence.
      if (pendingFrame.current !== null) return;
      requestId.current++;
      pendingFrame.current = requestAnimationFrame(() => {
        pendingFrame.current = null;
        void reload();
      });
    }).then((cleanup) => {
      if (disposed) { cleanup(); return; }
      unlisten = cleanup;
      setSubscriptionError("");
    }).catch(() => {
      if (!disposed) setSubscriptionError("自动刷新不可用，请重新读取。");
    });
    return () => { disposed = true; cancelRefresh(); unlisten(); };
  }, [cancelRefresh, rangeKey, reload, subscriptionAttempt]);

  const refresh = useCallback(() => {
    if (subscriptionError && alive.current && activeRange.current === rangeKey) {
      setSubscriptionAttempt(attempt => attempt + 1);
    }
    return reload();
  }, [rangeKey, reload, subscriptionError]);

  const schedules = result.key === rangeKey ? result.schedules : EMPTY_SCHEDULES;
  const byDate = useMemo(() => groupByScheduledDate(schedules), [schedules]);
  const selectMonth = useCallback((year: number, month: number) => {
    if (!validMonth(year, month)) return false;
    setNavigation((value) => ({ anchor: monthDate(year, month), selectedDate: selectedInMonth(value.selectedDate, year, month) }));
    return true;
  }, []);
  const moveMonth = useCallback((amount: number) => {
    setNavigation((value) => {
      const next = shiftMonth(value.anchor, amount);
      const year = next.getFullYear(); const month = next.getMonth() + 1;
      return validMonth(year, month) ? { anchor: next, selectedDate: selectedInMonth(value.selectedDate, year, month) } : value;
    });
  }, []);
  return {
    anchor, selectedDate, schedules, byDate, range,
    loading: result.key !== rangeKey || result.loading,
    error: result.key === rangeKey ? result.error : "",
    minYear: MIN_YEAR, maxYear: MAX_YEAR,
    canPrevious: anchor.getFullYear() > MIN_YEAR || anchor.getMonth() > 0,
    canNext: anchor.getFullYear() < MAX_YEAR || anchor.getMonth() < 11,
    selectMonth,
    setSelectedDate: (date: string) => setNavigation((value) => ({ ...value, selectedDate: date })),
    previousMonth: () => moveMonth(-1), nextMonth: () => moveMonth(1),
    currentMonth: () => setNavigation({ anchor: new Date(), selectedDate: todayKey() }),
    subscriptionError,
    reload: refresh
  };
}
