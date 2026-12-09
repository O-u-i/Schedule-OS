import { act, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../../app/App";
import type { Project } from "../projects/domain";
import type { FolderTreeGraph, WorkNodeDraft, WorkTreeGraph } from "./types";

const { createFolder, deleteFolder } = vi.hoisted(() => ({
  createFolder: vi.fn<(name: string) => Promise<string>>(),
  deleteFolder: vi.fn<(id: string) => Promise<void>>()
}));
const project: Project = {
  id: "project-a", name: "合成项目", description: "", currentProgress: 0,
  progressMode: "average", progressSource: "work_tree", legacyProgress: 0,
  status: "active", color: "ocean", customColor: "#2563EB", projectType: "long_term",
  recurrenceKind: null, recurrenceValue: null, recurrenceStartDate: null, recurrenceEndDate: null,
  recurrenceCount: null, recurrenceTrackingMode: "node", scheduledDays: 0, submittedDays: 0,
  averageActualIncrease: null, averageTargetVariance: null, archivedAt: null,
  nextScheduleDate: null, nextTargetProgress: null, createdAt: "", updatedAt: ""
};
const workTree: WorkTreeGraph = {
  tree: { id: "tree-a", projectId: project.id, rootNodeId: null, viewportX: 0, viewportY: 0,
    zoom: 1, settings: {}, isFavorite: false, lastOpenedAt: null, createdAt: "", updatedAt: "" },
  nodes: [], edges: []
};
const folders = new Map<string, FolderTreeGraph>();
function folderGraph(id: string, name: string): FolderTreeGraph {
  return {
    folder: { id, name, description: "", viewportX: 0, viewportY: 0, zoom: 1, settings: {},
      memberCount: 0, totalProgress: 0, createdAt: "", updatedAt: "" },
    nodes: [], edges: [], orderedProjectIds: []
  };
}

vi.mock("@tauri-apps/plugin-autostart", () => ({ isEnabled: async () => false }));
vi.mock("../../infrastructure/database/client", () => ({
  getDatabase: () => { throw new Error("Navigation tests require synthetic repositories"); }
}));
vi.mock("../../infrastructure/database/projectRepository", () => ({
  projectRepository: { list: async () => [project], get: async (id: string) => id === project.id ? project : null }
}));
vi.mock("../../infrastructure/database/projectScheduleRepository", () => ({
  projectScheduleRepository: { listRange: async () => [] }
}));
vi.mock("../../infrastructure/database/workTreeRepository", () => ({
  workTreeRepository: {
    getByProject: async (id: string) => id === project.id ? structuredClone(workTree) : null,
    createNode: async (treeId: string, draft: WorkNodeDraft) => {
      const id = "node-a";
      workTree.nodes.push({
        ...draft, id, treeId, metadata: {}, scheduleEntryId: null, scheduledDate: null, createdAt: "", updatedAt: ""
      });
      return id;
    }
  }
}));
vi.mock("../../infrastructure/database/projectFolderRepository", () => ({
  projectFolderRepository: {
    create: createFolder,
    delete: deleteFolder,
    getCatalog: async () => ({ folders: [...folders.values()].map(({ folder }) => folder), projectFolderIds: {} }),
    getGraph: async (id: string) => folders.get(id) ?? null
  }
}));

function open(path: string) {
  window.history.replaceState(null, "", `#${path}`);
  render(<App />);
  return userEvent.setup();
}

function library() {
  return within(screen.getByRole("complementary", { name: "工作树项目与文件夹" }));
}

async function expectOverview() {
  expect(await screen.findByRole("region", { name: "项目空间" })).toBeVisible();
  expect(window.location.hash).toBe("#/work-trees");
}

async function submitFolder(user: ReturnType<typeof open>) {
  await user.click(library().getByRole("button", { name: "文件夹" }));
  const form = within(screen.getByRole("dialog", { name: "创建项目文件夹" }));
  // Let the dialog finish its initial focus before typing.
  await new Promise<number>(requestAnimationFrame);
  await user.type(form.getByRole("textbox", { name: "文件夹名称 *" }), "新合成文件夹");
  await user.click(form.getByRole("button", { name: "保存文件夹" }));
  return form;
}

function deferredWrite() {
  let finish!: () => void;
  const pending = new Promise<void>((resolve) => { finish = resolve; });
  return { pending, finish };
}

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", class {
    observe() {}
    unobserve() {}
    disconnect() {}
  });
  workTree.nodes = [];
  folders.clear();
  folders.set("folder-a", folderGraph("folder-a", "合成文件夹"));
  createFolder.mockReset().mockImplementation(async (name) => {
    folders.set("folder-new", folderGraph("folder-new", name));
    return "folder-new";
  });
  deleteFolder.mockReset().mockImplementation(async (id) => { folders.delete(id); });
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  window.history.replaceState(null, "", "/");
  localStorage.removeItem("worktree-collapsed-folder-ids");
});

describe("project workspace overview navigation", () => {
  it.each([
    { from: "folder", path: "/work-trees/folders/folder-a", heading: "合成文件夹", timing: "during navigation", beforeOverviewRenders: true },
    { from: "folder", path: "/work-trees/folders/folder-a", heading: "合成文件夹", timing: "after the overview renders", beforeOverviewRenders: false },
    { from: "project", path: "/work-trees/project-a", heading: "合成项目", timing: "after the overview renders", beforeOverviewRenders: false }
  ])("stays in the overview when a creation from the $from canvas finishes $timing", async ({ path, heading, beforeOverviewRenders }) => {
    const { pending, finish } = deferredWrite();
    const create = createFolder.getMockImplementation()!;
    createFolder.mockImplementationOnce(async (name) => {
      await pending;
      return create(name);
    });
    const user = open(path);
    await screen.findByRole("heading", { name: heading, level: 1 });
    const form = await submitFolder(user);
    expect(form.getByRole("button", { name: "正在保存…" })).toBeDisabled();
    await user.click(form.getByRole("button", { name: "取消" }));
    const overview = library().getByRole("button", { name: "项目总览" });

    if (beforeOverviewRenders) {
      await act(async () => {
        fireEvent.click(overview);
        expect(window.location.hash).toBe("#/work-trees");
        finish();
      });
    } else {
      await user.click(overview);
      await expectOverview();
      await act(async () => finish());
    }

    expect(window.location.hash).toBe("#/work-trees");
    await expectOverview();
    expect(await library().findByRole("button", { name: /^新合成文件夹/ })).toBeVisible();
  });

  it("returns from the project canvas through the library button", async () => {
    const user = open("/work-trees/project-a");
    await screen.findByRole("heading", { name: "合成项目", level: 1 });
    await user.click(library().getByRole("button", { name: "项目总览" }));
    await expectOverview();
    expect(screen.queryByRole("heading", { name: "合成项目", level: 1 })).not.toBeInTheDocument();
    await user.click(await screen.findByRole("button", { name: "打开 合成项目" }));
    expect(await screen.findByRole("heading", { name: "合成项目", level: 1 })).toBeVisible();
    expect(window.location.hash).toBe("#/work-trees/project-a");
  });

  it("returns from the folder canvas through the header with the library closed", async () => {
    const user = open("/work-trees/folders/folder-a");
    await screen.findByRole("heading", { name: "合成文件夹", level: 1 });
    await user.click(screen.getByRole("button", { name: "收起项目库" }));
    await user.click(screen.getByRole("button", { name: "项目总览" }));
    await expectOverview();
    expect(screen.queryByRole("heading", { name: "合成文件夹", level: 1 })).not.toBeInTheDocument();
  });

  it("keeps the project draft when cancelling the return, then opens the overview on discard", async () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    const user = open("/work-trees/project-a");
    await screen.findByRole("heading", { name: "合成项目", level: 1 });
    await user.click(screen.getByRole("button", { name: "新建节点" }));
    const draft = await screen.findByRole("textbox", { name: "描述" });
    await user.type(draft, "未保存的合成草稿");
    const overview = library().getByRole("button", { name: "项目总览" });

    await user.click(overview);
    expect(confirm).toHaveBeenCalledOnce();
    expect(window.location.hash).toBe("#/work-trees/project-a");
    expect(draft).toHaveValue("未保存的合成草稿");

    confirm.mockReturnValue(true);
    await user.click(overview);
    await expectOverview();
    expect(screen.queryByRole("textbox", { name: "描述" })).not.toBeInTheDocument();
  });

  it("opens the created folder while the original canvas is still current", async () => {
    const user = open("/work-trees/folders/folder-a");
    await screen.findByRole("heading", { name: "合成文件夹", level: 1 });
    await submitFolder(user);
    expect(await screen.findByRole("heading", { name: "新合成文件夹", level: 1 })).toBeVisible();
    expect(window.location.hash).toBe("#/work-trees/folders/folder-new");
  });

  it("does not return to the overview again when the previous folder is deleted", async () => {
    const { pending, finish } = deferredWrite();
    deleteFolder.mockImplementationOnce(async (id) => {
      await pending;
      folders.delete(id);
    });
    vi.spyOn(window, "confirm").mockReturnValue(true);
    const user = open("/work-trees/folders/folder-a");
    await screen.findByRole("heading", { name: "合成文件夹", level: 1 });
    await user.click(library().getByRole("button", { name: "删除 合成文件夹" }));
    expect(screen.getByText("正在保存…")).toBeVisible();
    await user.click(library().getByRole("button", { name: "项目总览" }));
    await expectOverview();
    await user.click(await screen.findByRole("button", { name: "打开 合成项目" }));
    await screen.findByRole("heading", { name: "合成项目", level: 1 });

    await act(async () => finish());

    expect(window.location.hash).toBe("#/work-trees/project-a");
    expect(screen.getByRole("heading", { name: "合成项目", level: 1 })).toBeVisible();
  });

  it("replaces the active folder route with the overview when deleting it", async () => {
    vi.spyOn(window, "confirm").mockReturnValue(true);
    const user = open("/work-trees/folders/folder-a");
    await screen.findByRole("heading", { name: "合成文件夹", level: 1 });
    const historyLength = window.history.length;
    await user.click(library().getByRole("button", { name: "删除 合成文件夹" }));
    await expectOverview();
    expect(window.history.length).toBe(historyLength);
    expect(library().queryByRole("button", { name: "删除 合成文件夹" })).not.toBeInTheDocument();
  });
});
