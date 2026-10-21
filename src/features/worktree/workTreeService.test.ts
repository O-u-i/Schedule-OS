import { beforeEach, describe, expect, it, vi } from "vitest";

const createSchedule = vi.hoisted(() => vi.fn());
const publishDataChanged = vi.hoisted(() => vi.fn());
const getProject = vi.hoisted(() => vi.fn());
const getGraph = vi.hoisted(() => vi.fn());
const touchTree = vi.hoisted(() => vi.fn());

vi.mock("../../infrastructure/database/projectRepository", () => ({ projectRepository: { get: getProject } }));
vi.mock("../../infrastructure/database/workTreeRepository", () => ({
  workTreeRepository: { getByProject: getGraph, touch: touchTree }
}));
vi.mock("../../infrastructure/events/dataChangeBus", () => ({ publishDataChanged }));
vi.mock("../schedule/scheduleService", () => ({ scheduleService: { create: createSchedule } }));

import { workTreeService } from "./workTreeService";

describe("work-tree schedule creation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    createSchedule.mockResolvedValue("schedule-id");
    touchTree.mockResolvedValue(undefined);
  });

  it("loads a canvas without changing its plan revision or recently opened timestamp", async () => {
    const project = { id: "project-id", name: "Synthetic project" };
    const graph = { tree: { id: "tree-id" }, nodes: [], edges: [] };
    getProject.mockResolvedValue(project);
    getGraph.mockResolvedValue(graph);

    await expect(workTreeService.load("project-id")).resolves.toEqual({ project, graph });

    expect(getProject).toHaveBeenCalledExactlyOnceWith("project-id");
    expect(getGraph).toHaveBeenCalledExactlyOnceWith("project-id");
    expect(touchTree).not.toHaveBeenCalled();
    expect(publishDataChanged).not.toHaveBeenCalled();
  });

  it("keeps node links without injecting language-specific text into editable notes", async () => {
    await expect(workTreeService.scheduleNode("project-id", "node-id", "2026-10-20", 30)).resolves.toBe("schedule-id");
    expect(createSchedule).toHaveBeenCalledExactlyOnceWith({
      projectId: "project-id",
      workNodeId: "node-id",
      targetNodeIds: ["node-id"],
      scheduledDate: "2026-10-20",
      startProgress: 30,
      targetProgress: 40,
      note: ""
    });
    expect(publishDataChanged).toHaveBeenCalledExactlyOnceWith("worktree", "node-id");
  });
});
