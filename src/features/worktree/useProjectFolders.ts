import { useCallback, useEffect, useRef, useState } from "react";
import { subscribeDataChanged } from "../../infrastructure/events/dataChangeBus";
import { toErrorMessage } from "../../shared/errors";
import type { FolderTreeGraph, ProjectFolderCatalog } from "./types";
import { folderService } from "./folderService";

const EMPTY: ProjectFolderCatalog = { folders: [], projectFolderIds: {} };
const NO_GRAPHS: Record<string, FolderTreeGraph> = {};

export function useProjectFolders(mode: "graphs" | "catalog" | "off" = "graphs") {
  const [catalog, setCatalog] = useState<ProjectFolderCatalog>(EMPTY);
  const [graphs, setGraphs] = useState(NO_GRAPHS);
  const [loading, setLoading] = useState(mode !== "off");
  const [error, setError] = useState("");
  const latestRequest = useRef<symbol | null>(null);

  const reload = useCallback(async () => {
    const request = Symbol();
    latestRequest.current = request;
    setLoading(mode !== "off");
    setError("");
    if (mode === "off") {
      setCatalog(EMPTY);
      setGraphs(NO_GRAPHS);
      return;
    }
    try {
      const nextCatalog = await folderService.getCatalog();
      if (request !== latestRequest.current) return;
      const loaded = mode === "graphs" ? await Promise.all(
        nextCatalog.folders.map((folder) =>
          folderService.load(folder.id).then((graph) => [folder.id, graph] as const)
        )
      ) : [];
      if (request !== latestRequest.current) return;
      setCatalog(nextCatalog);
      setGraphs(loaded.length ? Object.fromEntries(loaded) : NO_GRAPHS);
    } catch (cause) {
      if (request === latestRequest.current) setError(toErrorMessage(cause));
    } finally {
      if (request === latestRequest.current) setLoading(false);
    }
  }, [mode]);

  useEffect(() => {
    void reload();
    if (mode === "off") return;
    let active = true;
    let cleanup: (() => void) | undefined;
    void subscribeDataChanged((payload) => {
      if (active && (payload.entity === "folder" || payload.entity === "project" || payload.entity === "progress")) {
        void reload();
      }
    }).then(release => {
      if (active) cleanup = release; else release();
    }).catch(cause => { if (active) setError(toErrorMessage(cause)); });
    return () => {
      active = false;
      latestRequest.current = null;
      cleanup?.();
    };
  }, [mode, reload]);

  return { catalog, graphs, loading, error, reload };
}
