import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Project } from "../../projects/domain";
import type { FolderTreeGraph, ProjectFolderCatalog } from "../types";
import { WorkTreeSidebar } from "./WorkTreeSidebar";

const project = {
  id: "p",
  name: "文件夹内部项目",
  description: "需要准备的研究资料",
  customColor: "#3778d4",
  color: "ocean",
  projectType: "long_term",
  currentProgress: 20
} as Project;

const catalog: ProjectFolderCatalog = {
  folders: [{
    id: "f",
    name: "可折叠文件夹",
    description: "",
    viewportX: 0,
    viewportY: 0,
    zoom: 1,
    settings: {},
    memberCount: 1,
    totalProgress: 20,
    createdAt: "",
    updatedAt: ""
  }],
  projectFolderIds: { p: "f" }
};

const graph = {
  folder: catalog.folders[0],
  nodes: [],
  edges: [],
  orderedProjectIds: ["p"]
} as FolderTreeGraph;

function renderSidebar(overrides: Partial<Parameters<typeof WorkTreeSidebar>[0]> = {}) {
  const onMoveProject = vi.fn();
  const props = {
    projects: [project],
    folders: catalog,
    folderGraphs: { f: graph },
    loading: false,
    onSelect: vi.fn(),
    onSelectFolder: vi.fn(),
    onCreate: vi.fn(),
    onCreateFolder: vi.fn(),
    onEditFolder: vi.fn(),
    onDeleteFolder: vi.fn(),
    onMoveProject,
    ...overrides
  };
  render(<WorkTreeSidebar {...props} />);
  return props;
}

describe("WorkTreeSidebar folders", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });
  it("can narrow the library and restore it without changing folders", async () => {
    const user = userEvent.setup();
    const props = renderSidebar();
    await user.click(screen.getByRole("button", { name: "收窄项目库" }));
    expect(screen.getByRole("complementary", { name: "工作树项目与文件夹" })).toHaveClass("is-compact");
    expect(localStorage.getItem("scheduleos.library-compact")).toBe("true");
    await user.click(screen.getByRole("button", { name: "展开项目库" }));
    expect(screen.getByRole("complementary", { name: "工作树项目与文件夹" })).not.toHaveClass("is-compact");
    expect(props.onMoveProject).not.toHaveBeenCalled();
  });
  it("collapses and expands folder members", async () => {
    localStorage.clear();
    const user = userEvent.setup();
    render(
      <WorkTreeSidebar
        projects={[project]}
        folders={catalog}
        folderGraphs={{ f: graph }}
        loading={false}
        onSelect={vi.fn()}
        onSelectFolder={vi.fn()}
        onCreate={vi.fn()}
        onCreateFolder={vi.fn()}
        onEditFolder={vi.fn()}
        onDeleteFolder={vi.fn()}
        onMoveProject={vi.fn()}
      />
    );
    expect(screen.getByText("文件夹内部项目")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "折叠 可折叠文件夹" }));
    expect(screen.queryByText("文件夹内部项目")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "展开 可折叠文件夹" }));
    expect(screen.getByText("文件夹内部项目")).toBeInTheDocument();
  });

  it("reveals matching projects during search without changing collapsed preferences", async () => {
    localStorage.setItem("worktree-collapsed-folder-ids", '["f"]');
    const user = userEvent.setup();
    renderSidebar();
    expect(screen.queryByText("文件夹内部项目")).not.toBeInTheDocument();
    await user.type(screen.getByRole("searchbox", { name: "搜索项目" }), "研究资料");
    expect(screen.getByText("文件夹内部项目")).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("找到 1 个项目");
    await user.click(screen.getByRole("button", { name: "清除搜索" }));
    expect(screen.queryByText("文件夹内部项目")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "展开 可折叠文件夹" })).toHaveAttribute("aria-expanded", "false");
  });

  it("explains empty search results and offers a reset", async () => {
    const user = userEvent.setup();
    renderSidebar();
    await user.type(screen.getByRole("searchbox", { name: "搜索项目" }), "没有此项目");
    expect(screen.getByRole("status")).toHaveTextContent("没有找到匹配项目");
    expect(screen.queryByText("可折叠文件夹")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "清除搜索" }));
    expect(screen.getByText("文件夹内部项目")).toBeInTheDocument();
  });

  it("can move a project without dragging", async () => {
    const user = userEvent.setup();
    const props = renderSidebar();
    await user.click(screen.getByLabelText("文件夹内部项目 的项目操作"));
    await user.click(screen.getByRole("combobox", { name: "移动 文件夹内部项目 到文件夹" }));
    await user.click(screen.getByRole("option", { name: "未归类" }));
    expect(props.onMoveProject).toHaveBeenCalledWith("p", null);
    expect(screen.getByLabelText("文件夹内部项目 的项目操作")).toHaveFocus();
  });

  it("still shows folder members while their graph is unavailable", () => {
    renderSidebar({ folderGraphs: {} });
    expect(screen.getByText("文件夹内部项目")).toBeInTheDocument();
  });

  it("does not expose project archiving from the project library", () => {
    renderSidebar();
    expect(screen.queryByText("归档说明")).not.toBeInTheDocument();
    expect(screen.queryByText(/在“编辑项目”中归档/)).not.toBeInTheDocument();
  });

  it("does not crash when saving folder preferences is unavailable", () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("Storage unavailable"); });
    expect(() => renderSidebar()).not.toThrow();
    expect(screen.getByText("文件夹内部项目")).toBeInTheDocument();
  });

  it("provides an explicit overview destination when the page supports it", async () => {
    const onShowOverview = vi.fn();
    renderSidebar({ onShowOverview });
    await userEvent.click(screen.getByRole("button", { name: "项目总览" }));
    expect(onShowOverview).toHaveBeenCalledOnce();
  });
});
