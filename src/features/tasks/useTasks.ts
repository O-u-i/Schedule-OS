import { useCallback, useEffect, useState } from "react";
import { toErrorMessage } from "../../shared/errors";
import { taskService } from "./taskService";
import type { Task } from "./domain";

type Loader = () => Promise<Task[]>;

export function useTasks(loader: Loader, dependencies: readonly unknown[] = []) {
  const [tasks, setTasks] = useState<Task[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const reload = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      setTasks(await loader());
    } catch (cause) {
      setError(toErrorMessage(cause));
    } finally {
      setLoading(false);
    }
  }, dependencies);

  useEffect(() => {
    void reload();
  }, [reload]);

  return { tasks, loading, error, reload };
}

