import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { Project } from "../../projects/domain";
import type { FolderTreeGraph, ProjectFolderCatalog } from "../types";
import { WorkTreeSidebar } from "./WorkTreeSidebar";

const project = {
  id: "p",
  name: "文件夹内部项目",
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

describe("WorkTreeSidebar folders", () => {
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
});
