import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ComponentProps } from "react";
import { createMemoryRouter, Link, Outlet, RouterProvider } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Project } from "../projects/domain";
import type { WorkNode, WorkTreeGraph } from "./types";

type CanvasProps = ComponentProps<typeof import("./components/WorkTreeCanvas").WorkTreeCanvas>;
const state = vi.hoisted(() => ({
  load: vi.fn(), createNode: vi.fn(), deleteNode: vi.fn(), moveNode: vi.fn(),
  saveSettings: vi.fn(), replaceGraph: vi.fn(), getProject: vi.fn(),
  updateNode: vi.fn(), updateEdge: vi.fn(), deleteEdge: vi.fn(), canvas: null as CanvasProps | null
}));
vi.mock("@xyflow/react", () => ({ ReactFlowProvider: ({ children }: { children: React.ReactNode }) => children }));
vi.mock("../projects/useProjects", () => ({ useProjects: () => ({ projects: [], loading: false, reload: vi.fn() }) }));
vi.mock("./useProjectFolders", () => ({ useProjectFolders: () => ({ catalog: { folders: [], memberships: [] }, graphs: {}, loading: false, reload: vi.fn() }) }));
vi.mock("../../infrastructure/events/dataChangeBus", () => ({ subscribeDataChanged: async () => () => undefined }));
vi.mock("../projects/projectService", () => ({ projectService: { get: state.getProject } }));
vi.mock("./workTreeService", () => ({ workTreeService: { ...state, statusLabel: (value: string) => value } }));
vi.mock("./components/WorkTreeSidebar", () => ({ WorkTreeSidebar: () => <aside>项目列表</aside> }));
vi.mock("./components/WorkTreeCanvas", () => ({ WorkTreeCanvas: (props: CanvasProps) => {
  state.canvas = props;
  return <div>
    <button onClick={() => props.onSelectNode("n")}>选中节点</button>
    <button onClick={() => props.onSelectNode("other")}>选中另一节点</button>
    <button onClick={() => props.onSelectEdge("e")}>选中关系</button>
    <button onClick={() => { props.onSelectNode(null); props.onSelectEdge(null); }}>清空选择</button>
    <button onClick={() => void props.onCreateNode(0, 0)}>新建合成节点</button>
    <button onClick={() => void props.onMoveNode("n", 20, 30)}>移动合成节点</button>
    <button disabled={!props.canUndo} onClick={() => void props.onUndo()}>撤销合成操作</button>
  </div>;
} }));
import { WorkTreePage } from "./WorkTreePage";

function node(id: string): WorkNode {
  return {
    id, treeId: "tree", title: "合成节点", description: "", status: "not_started", weight: 1,
    includeInProgress: true, isOptional: false, nodeType: "task", positionX: 0, positionY: 0,
    width: 200, height: 100, deadline: null, metadata: {}, scheduleEntryId: null,
    scheduledDate: null, createdAt: "", updatedAt: ""
  };
}
function result(id: string) {
  return {
    project: { id, name: `项目 ${id.toUpperCase()}`, description: "", currentProgress: 0,
      progressMode: "average", projectType: "long_term", recurrenceTrackingMode: "node" } as Project,
    graph: {
      tree: { id: `tree-${id}`, projectId: id, rootNodeId: null, settings: { locked: false },
        viewportX: 0, viewportY: 0, zoom: 1, isFavorite: false, lastOpenedAt: null, createdAt: "", updatedAt: "" },
      nodes: [node("n"), node("other")],
      edges: [{ id: "e", treeId: `tree-${id}`, sourceNodeId: "n", targetNodeId: "other",
        relationType: "sequence", isRequired: true, label: "", metadata: {}, createdAt: "", updatedAt: "" }]
    } as WorkTreeGraph
  };
}
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((accept) => { resolve = accept; });
  return { promise, resolve };
}
function open() {
  const router = createMemoryRouter([{
    element: <><Link to="/settings">主导航设置</Link><Outlet /></>,
    children: [
      { path: "/work-trees/:projectId", element: <WorkTreePage /> },
      { path: "/settings", element: <h1>设置页</h1> }
    ]
  }], { initialEntries: ["/work-trees/a"] });
  render(<RouterProvider router={router} />);
  return router;
}
async function navigate(router: ReturnType<typeof open>, id: string) {
  await act(async () => { await router.navigate(`/work-trees/${id}`); });
  await screen.findByRole("heading", { name: `项目 ${id.toUpperCase()}` });
}
beforeEach(() => {
  vi.resetAllMocks(); state.canvas = null;
  state.load.mockImplementation(async (id: string) => result(id));
  state.createNode.mockResolvedValue("new"); state.saveSettings.mockResolvedValue(undefined);
  state.getProject.mockImplementation(async (id: string) => result(id).project);
});
afterEach(() => vi.restoreAllMocks());

describe("workspace integration regressions", () => {
  it.each([
    ["选中节点", "描述", "未保存节点"],
    ["选中关系", "标签（可选）", "未保存关系"]
  ])("keeps dirty content after cancelled deselection: %s", async (select, label, text) => {
    const user = userEvent.setup(); vi.spyOn(window, "confirm").mockReturnValue(false); open();
    await screen.findByRole("heading", { name: "项目 A" });
    await user.click(screen.getByRole("button", { name: select }));
    await user.type(screen.getByRole("textbox", { name: label }), text);
    await user.click(screen.getByRole("button", { name: "清空选择" }));
    expect(screen.getByRole("textbox", { name: label })).toHaveValue(text);
  });

  it("does not create or replace dirty selection without discard permission", async () => {
    const user = userEvent.setup(); vi.spyOn(window, "confirm").mockReturnValue(false); open();
    await screen.findByRole("heading", { name: "项目 A" });
    await user.click(screen.getByRole("button", { name: "选中节点" }));
    await user.type(screen.getByRole("textbox", { name: "描述" }), "未保存");
    await user.click(screen.getByRole("button", { name: "新建合成节点" }));
    expect(state.createNode).not.toHaveBeenCalled();
    expect(screen.getByRole("textbox", { name: "描述" })).toHaveValue("未保存");
  });

  it("opens the newly created node instead of retaining the old edge inspector", async () => {
    const user = userEvent.setup(); let created = false;
    state.createNode.mockImplementation(async () => { created = true; return "new"; });
    state.load.mockImplementation(async (id: string) => {
      const value = result(id);
      if (created) value.graph.nodes.push({ ...node("new"), title: "新创建的合成节点" });
      return value;
    });
    open(); await screen.findByRole("heading", { name: "项目 A" });
    await user.click(screen.getByRole("button", { name: "选中关系" }));
    await user.click(screen.getByRole("button", { name: "新建合成节点" }));
    expect(await screen.findByRole("textbox", { name: "标题" })).toHaveValue("新创建的合成节点");
  });

  it("rejects a stale home write while a lock write is pending", async () => {
    const pending = deferred<void>(); state.saveSettings.mockReturnValueOnce(pending.promise); open();
    await screen.findByRole("heading", { name: "项目 A" });
    const canvas = state.canvas!;
    let first!: Promise<void>, second!: Promise<void>;
    act(() => { first = canvas.onLockChange(true); second = canvas.onSetHome({ x: 2, y: 3, zoom: 1 }); });
    await waitFor(() => expect(state.saveSettings).toHaveBeenCalledTimes(1));
    await act(async () => { pending.resolve(); await first; await second; });
    expect(state.saveSettings).toHaveBeenCalledTimes(1);
    expect(state.saveSettings.mock.calls[0][1]).toMatchObject({ locked: true });
  });

  it.each([false, true])("preserves selection after an old deletion finishes; return to A: %s", async (returnToA) => {
    const user = userEvent.setup(), pending = deferred<void>();
    vi.spyOn(window, "confirm").mockReturnValue(true); state.deleteNode.mockReturnValueOnce(pending.promise);
    const router = open(); await screen.findByRole("heading", { name: "项目 A" });
    await user.click(screen.getByRole("button", { name: "选中节点" }));
    await user.click(screen.getByRole("button", { name: "删除" }));
    await waitFor(() => expect(state.deleteNode).toHaveBeenCalled());
    await navigate(router, "b"); if (returnToA) await navigate(router, "a");
    await user.click(screen.getByRole("button", { name: "选中另一节点" }));
    await user.type(screen.getByRole("textbox", { name: "描述" }), "新打开的草稿");
    await act(async () => pending.resolve());
    expect(screen.getByRole("textbox", { name: "描述" })).toHaveValue("新打开的草稿");
  });

  it("blocks real application navigation until the dirty editor is discarded", async () => {
    const user = userEvent.setup(), confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    const router = open(); await screen.findByRole("heading", { name: "项目 A" });
    await user.click(screen.getByRole("button", { name: "选中节点" }));
    await user.type(screen.getByRole("textbox", { name: "描述" }), "跨页草稿");
    await user.click(screen.getByRole("link", { name: "主导航设置" }));
    expect(confirm).toHaveBeenCalled(); expect(router.state.location.pathname).toBe("/work-trees/a");
    expect(screen.getByRole("textbox", { name: "描述" })).toHaveValue("跨页草稿");
    confirm.mockReturnValue(true); await user.click(screen.getByRole("link", { name: "主导航设置" }));
    expect(await screen.findByRole("heading", { name: "设置页" })).toBeInTheDocument();
  });

  it("does not mark a new route saved after an old undo project refresh finishes", async () => {
    const user = userEvent.setup(); vi.spyOn(window, "confirm").mockReturnValue(true);
    const router = open(); await screen.findByRole("heading", { name: "项目 A" });
    await user.click(screen.getByRole("button", { name: "移动合成节点" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "撤销合成操作" })).toBeEnabled());
    const oldRefresh = deferred<Project>(); state.getProject.mockReturnValueOnce(oldRefresh.promise);
    await user.click(screen.getByRole("button", { name: "撤销合成操作" }));
    await waitFor(() => expect(state.getProject).toHaveBeenCalledWith("a"));
    await navigate(router, "b");
    const newWrite = deferred<void>(); state.moveNode.mockReturnValueOnce(newWrite.promise);
    await user.click(screen.getByRole("button", { name: "移动合成节点" }));
    expect(screen.getByText("正在保存…")).toBeInTheDocument();
    await act(async () => oldRefresh.resolve(result("a").project));
    expect(screen.getByText("正在保存…")).toBeInTheDocument();
    await act(async () => newWrite.resolve());
  });

  it("does not report an obsolete save reload failure after returning to A", async () => {
    const user = userEvent.setup(), oldRefresh = deferred<ReturnType<typeof result>>();
    let loads = 0;
    state.load.mockImplementation((id: string) => id === "a" && ++loads === 2 ? oldRefresh.promise : Promise.resolve(result(id)));
    const router = open(); await screen.findByRole("heading", { name: "项目 A" });
    await user.click(screen.getByRole("button", { name: "移动合成节点" }));
    await waitFor(() => expect(state.load).toHaveBeenCalledTimes(2));
    await navigate(router, "b"); await navigate(router, "a");
    await act(async () => oldRefresh.resolve(result("a")));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.getByText("已保存")).toBeInTheDocument();
  });
});
