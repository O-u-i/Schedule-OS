import { useCallback, useEffect, useMemo, useState } from "react";
import { subscribeDataChanged } from "../../infrastructure/events/dataChangeBus";
import { monthGrid, shiftMonth, todayKey } from "../../shared/dates";
import { toErrorMessage } from "../../shared/errors";
import type { ProjectSchedule } from "./domain";
import { scheduleService } from "./scheduleService";

export function useScheduleWorkspace() {
  const [anchor, setAnchor] = useState(() => new Date());
  const [selectedDate, setSelectedDate] = useState(todayKey());
  const [schedules, setSchedules] = useState<ProjectSchedule[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const range = useMemo(() => monthGrid(anchor), [anchor]);

  const reload = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      setSchedules(await scheduleService.listRange(range.start, range.end));
    } catch (cause) {
      setError(toErrorMessage(cause));
    } finally {
      setLoading(false);
    }
  }, [range.end, range.start]);

  useEffect(() => void reload(), [reload]);

  useEffect(() => {
    let disposed = false;
    let unlisten: () => void = () => {};
    void subscribeDataChanged((payload) => {
      if (!disposed && payload.entity !== "settings") void reload();
    }).then((cleanup) => {
      if (disposed) cleanup();
      else unlisten = cleanup;
    });
    return () => {
      disposed = true;
      unlisten();
    };
  }, [reload]);

  const byDate = useMemo(() => {
    const result = new Map<string, ProjectSchedule[]>();
    for (const schedule of schedules) {
      const items = result.get(schedule.scheduledDate) ?? [];
      items.push(schedule);
      result.set(schedule.scheduledDate, items);
    }
    return result;
  }, [schedules]);

  return {
    anchor,
    selectedDate,
    schedules,
    byDate,
    loading,
    error,
    range,
    setSelectedDate,
    previousMonth: () => setAnchor((value) => shiftMonth(value, -1)),
    nextMonth: () => setAnchor((value) => shiftMonth(value, 1)),
    currentMonth: () => {
      setAnchor(new Date());
      setSelectedDate(todayKey());
    },
    reload
  };
}
