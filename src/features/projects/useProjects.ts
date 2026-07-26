import { useCallback, useEffect, useState } from "react";
import { toErrorMessage } from "../../shared/errors";
import type { Project } from "./domain";
import { projectService } from "./projectService";
import { subscribeDataChanged } from "../../infrastructure/events/dataChangeBus";

export function useProjects() {
  const [projects, setProjects] = useState<Project[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const reload = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      setProjects(await projectService.list());
    } catch (cause) {
      setError(toErrorMessage(cause));
    } finally {
      setLoading(false);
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
    });
    return () => {
      disposed = true;
      unlisten();
    };
  }, [reload]);

  return { projects, loading, error, reload };
}
