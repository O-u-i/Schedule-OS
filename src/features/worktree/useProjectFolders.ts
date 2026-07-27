import { useCallback, useEffect, useState } from "react";
import { subscribeDataChanged } from "../../infrastructure/events/dataChangeBus";
import { toErrorMessage } from "../../shared/errors";
import type { FolderTreeGraph, ProjectFolderCatalog } from "./types";
import { folderService } from "./folderService";

const EMPTY: ProjectFolderCatalog = { folders: [], projectFolderIds: {} };

export function useProjectFolders() {
  const [catalog, setCatalog] = useState<ProjectFolderCatalog>(EMPTY);
  const [graphs, setGraphs] = useState<Record<string, FolderTreeGraph>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const reload = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const nextCatalog = await folderService.getCatalog();
      const loaded = await Promise.all(
        nextCatalog.folders.map((folder) =>
          folderService.load(folder.id).then((graph) => [folder.id, graph] as const)
        )
      );
      setCatalog(nextCatalog);
      setGraphs(Object.fromEntries(loaded));
    } catch (cause) {
      setError(toErrorMessage(cause));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void reload();
    let cleanup: () => void = () => undefined;
    void subscribeDataChanged((payload) => {
      if (payload.entity === "folder" || payload.entity === "project" || payload.entity === "progress") {
        void reload();
      }
    }).then((value) => { cleanup = value; });
    return () => cleanup();
  }, [reload]);

  return { catalog, graphs, loading, error, reload };
}
