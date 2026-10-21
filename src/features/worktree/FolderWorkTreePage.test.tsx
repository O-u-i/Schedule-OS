import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ComponentProps, ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { FolderTreeCanvas } from "./components/FolderTreeCanvas";
import type { FolderTreeGraph, ProjectFolderCatalog } from "./types";

const state = vi.hoisted(() => ({
  folderId: "a", navigate: vi.fn(), load: vi.fn(), moveNode: vi.fn(), createEdge: vi.fn(), resizeNode: vi.fn(), moveProject: vi.fn(), saveViewport: vi.fn(), saveSettings: vi.fn(), reload: vi.fn(),
  canvasProps: null as unknown as ComponentProps<typeof FolderTreeCanvas>,
  folders: { catalog: { folders: [], projectFolderIds: {} } as ProjectFolderCatalog, graphs: {} as Record<string, FolderTreeGraph>, loading: false, error: "", reload: vi.fn() }
}));
vi.mock("react-router-dom", () => ({ useParams: () => ({ folderId: state.folderId }), useNavigate: () => state.navigate }));
vi.mock("@xyflow/react", () => ({ ReactFlowProvider: ({ children }: { children: ReactNode }) => children }));
vi.mock("../projects/useProjects", () => ({ useProjects: () => ({ projects: [], loading: false, error: "", reload: state.reload }) }));
vi.mock("./useProjectFolders", () => ({ useProjectFolders: () => state.folders }));
vi.mock("./folderService", () => ({ folderService: state }));
vi.mock("../projects/ProjectForm", () => ({ ProjectForm: () => null }));
vi.mock("./components/FolderForm", () => ({ FolderForm: () => null }));
vi.mock("./components/WorkTreeSidebar", () => ({ WorkTreeSidebar: () => <aside>项目库导航</aside> }));
vi.mock("./components/FolderTreeCanvas", () => ({ FolderTreeCanvas: (props: ComponentProps<typeof FolderTreeCanvas>) => {
  state.canvasProps = props;
  return <div><button onClick={() => props.onSelectProject(props.nodes[0]?.projectId ?? null)}>查看项目节点</button><button onClick={() => void props.onMoveNode("p-a", 100, 200)}>移动节点</button><button onClick={() => void props.onResizeNode("p-a", 220, 120)}>调整节点</button><button onClick={() => void props.onConnect({ source: "p-a", target: "p-b", sourceHandle: null, targetHandle: null })}>连接项目</button></div>;
} }));
import { FolderWorkTreePage } from "./FolderWorkTreePage";

function graph(id: string, locked = false): FolderTreeGraph {
  return { folder: { id, name: `文件夹 ${id.toUpperCase()}`, settings: { locked }, viewportX: 0, viewportY: 0, zoom: 1, memberCount: 1, totalProgress: 25, description: "", createdAt: "", updatedAt: "" }, nodes: [{ projectId: `p-${id}`, folderId: id, name: `项目 ${id.toUpperCase()}`, description: "项目说明", currentProgress: 25, positionX: 0, positionY: 0, width: 200, height: 100, status: "active", customColor: "#356aea", color: "ocean", projectType: "long_term", createdAt: "", updatedAt: "" }], edges: [], orderedProjectIds: [`p-${id}`] };
}
beforeEach(() => {
  vi.clearAllMocks();
  state.folderId = "a";
  state.folders = { catalog: { folders: [graph("a").folder, graph("b").folder], projectFolderIds: { "p-a": "a", "p-b": "b" } }, graphs: { a: graph("a"), b: graph("b") }, loading: false, error: "", reload: vi.fn().mockResolvedValue(undefined) };
  state.load.mockImplementation(async (id: string) => graph(id));
  state.moveNode.mockResolvedValue(undefined); state.resizeNode.mockResolvedValue(undefined);
  state.createEdge.mockResolvedValue("edge");
});

describe("folder workspace safety and navigation", () => {
  it("does not let a save from the previous folder replace the current folder", async () => {
    let finish!: () => void;
    state.resizeNode.mockImplementation(() => new Promise<void>((resolve) => { finish = resolve; }));
    const { rerender } = render(<FolderWorkTreePage />);
    await screen.findByRole("heading", { name: /文件夹 A$/, level: 1 });
    fireEvent.click(screen.getByRole("button", { name: "调整节点" }));
    await waitFor(() => expect(state.resizeNode).toHaveBeenCalledOnce());
    state.folderId = "b"; rerender(<FolderWorkTreePage />);
    await screen.findByRole("heading", { name: /文件夹 B$/, level: 1 });
    await act(async () => finish());
    expect(screen.getByRole("heading", { name: /文件夹 B$/, level: 1 })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: /文件夹 A$/, level: 1 })).not.toBeInTheDocument();
  });
  it("allows inspecting locked projects but blocks layout and structure callbacks", async () => {
    state.folders.graphs.a = graph("a", true);
    render(<FolderWorkTreePage />);
    await screen.findByRole("heading", { name: /文件夹 A$/, level: 1 });
    fireEvent.click(screen.getByRole("button", { name: "查看项目节点" }));
    expect(screen.getByRole("heading", { name: "项目 A" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "移动节点" }));
    fireEvent.click(screen.getByRole("button", { name: "连接项目" }));
    await act(async () => undefined);
    expect(state.moveNode).not.toHaveBeenCalled();
    expect(state.createEdge).not.toHaveBeenCalled();
  });
  it("keeps read failures visible without an existing graph", () => {
    state.folders.graphs = {}; state.folders.error = "合成读取失败";
    render(<FolderWorkTreePage />);
    expect(screen.getByRole("alert")).toHaveTextContent("合成读取失败");
    expect(screen.getByRole("button", { name: "重新读取" })).toBeInTheDocument();
  });
  it("can close the inspector and collapse navigation instead of shrinking the canvas", async () => {
    render(<FolderWorkTreePage />);
    await screen.findByRole("heading", { name: /文件夹 A$/, level: 1 });
    fireEvent.click(screen.getByRole("button", { name: "查看项目节点" }));
    fireEvent.click(screen.getByRole("button", { name: "关闭详情" }));
    expect(screen.queryByRole("heading", { name: "项目 A" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "收起项目库" }));
    expect(screen.queryByText("项目库导航")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "展开项目库" })).toBeInTheDocument();
  });
  it("serializes writes and reports a failed save", async () => {
    let finish!: () => void;
    state.moveNode.mockImplementationOnce(() => new Promise<void>((resolve) => { finish = resolve; })).mockRejectedValueOnce(new Error("合成保存失败"));
    render(<FolderWorkTreePage />);
    await screen.findByRole("heading", { name: /文件夹 A$/, level: 1 });
    fireEvent.click(screen.getByRole("button", { name: "移动节点" }));
    fireEvent.click(screen.getByRole("button", { name: "移动节点" }));
    await waitFor(() => expect(state.moveNode).toHaveBeenCalledOnce());
    await act(async () => finish());
    await waitFor(() => expect(state.moveNode).toHaveBeenCalledTimes(2));
    expect(await screen.findByRole("alert")).toHaveTextContent("合成保存失败");
  });
});
