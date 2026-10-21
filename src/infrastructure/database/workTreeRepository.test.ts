import { beforeEach, describe, expect, it, vi } from "vitest";
import { getDatabase } from "./client";
import { workTreeRepository } from "./workTreeRepository";
import type { WorkEdge, WorkNode, WorkNodeDraft, WorkTreeGraph } from "../../features/worktree/types";
vi.mock("./client", () => ({ getDatabase: vi.fn() }));
const execute = vi.fn<(query: string, args?: unknown[]) => Promise<{ rowsAffected: number }>>(async () => ({ rowsAffected: 1 }));
const select = vi.fn();
const graph = (node: Partial<WorkNode> = {}): WorkTreeGraph => ({ tree: { id: "t", projectId: "p" }, edges: [], nodes: [{ id: "n", title: "合成旧节点", nodeType: "task", metadata: {}, ...node }] } as unknown as WorkTreeGraph);
describe("legacy graph history protects planning records", () => {
  beforeEach(() => { vi.clearAllMocks(); select.mockResolvedValue([]); vi.mocked(getDatabase).mockResolvedValue({ select, execute } as unknown as Awaited<ReturnType<typeof getDatabase>>); });
  it("retains planning metadata and evidence association when reading the canvas", async () => {
    select.mockResolvedValueOnce([{ id: "t", project_id: "p", settings: "{}" }]).mockResolvedValueOnce([{ id: "n", tree_id: "t", title: "合成节点", metadata: "{}", parent_id: "group", planned_start: "2026-10-19", planned_end: "2026-10-25", estimate_minutes: 90, acceptance_criteria: "验证结果", has_planning_references: 1 }]).mockResolvedValueOnce([]);
    const result = await workTreeRepository.getByProject("p");
    expect(result?.nodes[0]).toMatchObject({ parentId: "group", plannedStart: "2026-10-19", plannedEnd: "2026-10-25", estimateMinutes: 90, acceptanceCriteria: "验证结果", hasPlanningReferences: true });
  });
  it("rejects a planning snapshot before any destructive restore request", async () => {
    await expect(workTreeRepository.replaceGraph(graph({ estimateMinutes: 0 }))).rejects.toThrow("旧整图撤销"); expect(execute).not.toHaveBeenCalled();
  });
  it("checks live state so an old snapshot cannot erase newly attached evidence", async () => {
    const live = vi.spyOn(workTreeRepository, "getByProject").mockResolvedValue(graph({ hasPlanningReferences: true }));
    await expect(workTreeRepository.replaceGraph(graph())).rejects.toThrow("执行证据"); expect(execute).not.toHaveBeenCalled(); live.mockRestore();
  });
  it("keeps ordinary historical graphs undoable through the existing transaction request", async () => {
    const live = vi.spyOn(workTreeRepository, "getByProject").mockResolvedValue(graph());
    await workTreeRepository.replaceGraph(graph());
    expect(execute).toHaveBeenCalledWith(expect.stringContaining("work_tree_restore_requests"), expect.any(Array)); live.mockRestore();
  });
  it.each(["node", "edge"])("refuses whole-graph restore when a live %s has unreadable raw metadata", async (entity) => {
    const live = vi.spyOn(workTreeRepository, "getByProject").mockResolvedValue(graph());
    select.mockResolvedValue([{ id: `${entity}-with-legacy-metadata` }]);
    try {
      await expect(workTreeRepository.replaceGraph(graph())).rejects.toThrow("扩展信息无法安全解析");
      expect(execute).not.toHaveBeenCalled();
      expect(select).toHaveBeenCalledWith(expect.stringContaining("work_nodes"), ["t"]);
      expect(select).toHaveBeenCalledWith(expect.stringContaining("work_edges"), ["t"]);
    } finally { live.mockRestore(); }
  });
  it.each([null, [], "{legacyKey: true}", 0, true, undefined])("refuses an incoming node snapshot with non-object metadata %s before any write", async (metadata) => {
    const live = vi.spyOn(workTreeRepository, "getByProject").mockResolvedValue(graph());
    try {
      await expect(workTreeRepository.replaceGraph(graph({ metadata } as unknown as Partial<WorkNode>))).rejects.toThrow("扩展信息无法安全解析");
      expect(execute).not.toHaveBeenCalled();
    } finally { live.mockRestore(); }
  });
  it("refuses an incoming edge snapshot with non-object metadata before any write", async () => {
    const live = vi.spyOn(workTreeRepository, "getByProject").mockResolvedValue(graph());
    const candidate = graph(); candidate.edges = [{ id: "e", metadata: [] } as unknown as WorkEdge];
    try {
      await expect(workTreeRepository.replaceGraph(candidate)).rejects.toThrow("扩展信息无法安全解析");
      expect(execute).not.toHaveBeenCalled();
    } finally { live.mockRestore(); }
  });
  it("fails closed without a restore request when checking raw metadata fails", async () => {
    const live = vi.spyOn(workTreeRepository, "getByProject").mockResolvedValue(graph());
    select.mockRejectedValueOnce(new Error("synthetic read failure"));
    try {
      await expect(workTreeRepository.replaceGraph(graph())).rejects.toThrow("恢复工作树历史失败，原数据未被更改。");
      expect(execute).not.toHaveBeenCalled();
    } finally { live.mockRestore(); }
  });
  it("keeps ordinary node updates available without rewriting legacy metadata", async () => {
    await workTreeRepository.updateNode("n", { title: "合成标题" } as WorkNodeDraft);
    expect(execute).toHaveBeenCalledOnce();
    expect(execute.mock.calls[0][0]).not.toContain("metadata");
    expect(select).not.toHaveBeenCalled();
  });
});
