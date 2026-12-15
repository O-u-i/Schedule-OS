import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { subscribeDataChanged } from "../../infrastructure/events/dataChangeBus";
import { folderService } from "./folderService";
import type { ProjectFolder, ProjectFolderCatalog } from "./types";
import { useProjectFolders } from "./useProjectFolders";

vi.mock("./folderService", () => ({ folderService: { getCatalog: vi.fn(), load: vi.fn() } }));
vi.mock("../../infrastructure/events/dataChangeBus", () => ({ subscribeDataChanged: vi.fn() }));

const folder = { id: "synthetic", name: "Synthetic folder" } as ProjectFolder;
const catalog = { folders: [folder], projectFolderIds: { p: folder.id } };
const graph = { folder, nodes: [], edges: [], orderedProjectIds: [] };

describe("folder loading", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(folderService.getCatalog).mockResolvedValue(catalog);
    vi.mocked(folderService.load).mockResolvedValue(graph);
    vi.mocked(subscribeDataChanged).mockResolvedValue(vi.fn());
  });

  it("still loads graphs by default and keeps the last complete result on a failed refresh", async () => {
    const { result } = renderHook(() => useProjectFolders());
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.graphs).toEqual({ synthetic: graph });
    vi.mocked(folderService.load).mockRejectedValueOnce(new Error("无法加载项目文件夹。"));
    await act(async () => result.current.reload());
    expect(result.current.error).toBe("无法加载项目文件夹。");
    expect(result.current.catalog).toEqual(catalog);
    expect(result.current.graphs).toEqual({ synthetic: graph });
  });

  it("refreshes the catalog on folder changes, ignoring late results and subscriptions after leaving", async () => {
    let finishRead!: (value: ProjectFolderCatalog) => void;
    let finishSubscribe!: (release: () => void) => void;
    const release = vi.fn();
    vi.mocked(folderService.getCatalog).mockReturnValueOnce(new Promise(resolve => { finishRead = resolve; }));
    vi.mocked(subscribeDataChanged).mockReturnValueOnce(new Promise(resolve => { finishSubscribe = resolve; }));
    const { result, rerender } = renderHook((mode: "catalog" | "off") => useProjectFolders(mode), { initialProps: "catalog" as "catalog" | "off" });
    const notify = vi.mocked(subscribeDataChanged).mock.calls[0][0];
    await act(async () => notify({ entity: "folder" }));
    expect(result.current.catalog).toEqual(catalog);
    await act(async () => finishRead({ folders: [], projectFolderIds: {} }));
    expect(result.current.catalog).toEqual(catalog);
    rerender("off");
    await act(async () => { notify({ entity: "project" }); finishSubscribe(release); });
    expect(release).toHaveBeenCalledOnce();
    expect(subscribeDataChanged).toHaveBeenCalledOnce();
    expect(folderService.getCatalog).toHaveBeenCalledTimes(2);
    expect(folderService.load).not.toHaveBeenCalled();
    expect(result.current.loading).toBe(false);
  });
});
