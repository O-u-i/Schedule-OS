import { useCallback, useEffect, useRef, useState } from "react";
import { toErrorMessage } from "../../shared/errors";
import type { Project } from "./domain";
import { projectService } from "./projectService";
import { subscribeDataChanged } from "../../infrastructure/events/dataChangeBus";

export function useProjects() {
  const [projects, setProjects] = useState<Project[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const generation = useRef<symbol | null>(null);

  const reload = useCallback(async () => {
    const request = Symbol();
    generation.current = request;
    setLoading(true);
    setError("");
    try {
      const next = await projectService.list();
      if (request === generation.current) setProjects(next);
    } catch (cause) {
      if (request === generation.current) setError(toErrorMessage(cause));
    } finally {
      if (request === generation.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  useEffect(() => {
    let disposed = false;
    let unlisten: () => void = () => {};
    void subscribeDataChanged((payload) => {
      if (!disposed && (payload.entity === "project" || payload.entity === "progress" || payload.entity === "schedule")) {
        void reload();
      }
    }).then((cleanup) => {
      if (disposed) cleanup();
      else unlisten = cleanup;
    }).catch(() => {
      if (!disposed) setError("自动刷新不可用，请重新读取。");
    });
    return () => {
      disposed = true;
      generation.current = null;
      unlisten();
    };
  }, [reload]);

  return { projects, loading, error, reload };
}
