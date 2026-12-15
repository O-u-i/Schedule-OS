import { useCallback, useEffect, useRef, useState } from "react";
import { subscribeDataChanged } from "../../infrastructure/events/dataChangeBus";
import { toErrorMessage } from "../../shared/errors";
import { planService } from "./planService";
import type { PackageCatalog, PlanSnapshot } from "./types";

export function usePlanWorkspace({ loadExchange = false, pollLive = false }: { loadExchange?: boolean; pollLive?: boolean } = {}) {
  const [snapshot, setSnapshot] = useState<PlanSnapshot | null>(null);
  const [catalog, setCatalog] = useState<PackageCatalog | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const loadedSnapshot = useRef<PlanSnapshot | null>(null);
  const inFlight = useRef<Promise<void> | null>(null);
  const pending = useRef<(() => Promise<void>) | null>(null);
  const previewRead = useRef<Promise<PlanSnapshot> | null>(null);
  const mounted = useRef(true);
  const latestRequest = useRef<symbol | null>(null);
  const refresh = useCallback(async () => {
    const request = Symbol();
    latestRequest.current = request;
    const current = () => mounted.current && request === latestRequest.current;
    if (!loadedSnapshot.current) setLoading(true);
    try {
      const next = await planService.read();
      if (!current()) return;
      loadedSnapshot.current = next;
      setSnapshot(next);
      setError("");
      if (loadExchange && next.snapshot_stale) {
        try {
          const exported = await planService.exportSnapshot();
          if (current()) {
            const refreshed = { ...next, snapshot_stale: exported.snapshot_stale };
            loadedSnapshot.current = refreshed;
            setSnapshot(refreshed);
          }
        } catch (cause) {
          if (current()) setError(`主本已读取，但反馈快照导出失败：${toErrorMessage(cause)}`);
        }
      }
      if (!current() || !loadExchange) return;
      try {
        const incoming = await planService.listPackages();
        if (current()) setCatalog(incoming);
      } catch (cause) {
        if (current()) setError(`主本已读取，交换目录暂不可读：${toErrorMessage(cause)}`);
      }
    } catch (cause) {
      if (current()) setError(toErrorMessage(cause));
    } finally {
      if (current()) setLoading(false);
    }
  }, [loadExchange]);
  const reload = useCallback(() => {
    if (!mounted.current) return Promise.resolve();
    // One pending read covers the whole burst. A caller saving a change must
    // wait for that read, not just for an older request already in progress.
    pending.current = refresh;
    if (inFlight.current) return inFlight.current;
    const drain = async () => {
      try {
        while (pending.current && mounted.current) {
          if (previewRead.current) {
            try { await previewRead.current; } catch { /* Reported by the preview caller. */ }
            continue;
          }
          const read = pending.current;
          pending.current = null;
          await read();
        }
      } finally {
        inFlight.current = null;
      }
    };
    inFlight.current = drain();
    return inFlight.current;
  }, [refresh]);
  const readForPreview = useCallback(async () => {
    const request = Symbol();
    latestRequest.current = request;
    const read = planService.read();
    previewRead.current = read;
    try {
      const next = await read;
      if (!mounted.current || request !== latestRequest.current) throw new Error("主本读取已被新的读取替代，请重新预览。");
      loadedSnapshot.current = next;
      setSnapshot(next);
      setError("");
      return next;
    } finally {
      if (previewRead.current === read) previewRead.current = null;
      if (mounted.current && request === latestRequest.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    mounted.current = true;
    let active = true;
    const onFocus = () => { if (active) void reload(); };
    // Let StrictMode discard its first effect before reading the master.
    void Promise.resolve().then(onFocus);
    window.addEventListener("focus", onFocus);
    let unsubscribe: (() => void) | undefined;
    void subscribeDataChanged(onFocus).then((release) => {
      if (active) unsubscribe = release; else release();
    }).catch(() => undefined);
    return () => {
      active = false;
      mounted.current = false;
      pending.current = null;
      latestRequest.current = null;
      window.removeEventListener("focus", onFocus);
      unsubscribe?.();
    };
  }, [reload]);
  useEffect(() => {
    if (!pollLive) return;
    let active = true;
    let checking = false;
    const check = async () => {
      if (checking || inFlight.current || previewRead.current || document.visibilityState !== "visible") return;
      checking = true;
      try {
        const latest = await planService.version();
        const current = loadedSnapshot.current;
        if (active && document.visibilityState === "visible" && (!current || current.master_id !== latest.master_id || current.revision !== latest.revision)) {
          await reload();
        }
      } catch { /* Keep visible data and drafts during transient maintenance. */ }
      finally { checking = false; }
    };
    const interval = window.setInterval(() => void check(), 5000);
    const onVisibility = () => void check();
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      active = false;
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [pollLive, reload]);
  return { snapshot, catalog, loading, error, reload, readForPreview };
}
