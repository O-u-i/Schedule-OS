import { beforeEach, describe, expect, it, vi } from "vitest";
import { getDatabase } from "./client";
import { projectScheduleRepository } from "./projectScheduleRepository";
vi.mock("./client", () => ({ getDatabase: vi.fn() }));
const select = vi.fn();
describe("schedule node selection excludes planning containers", () => {
  beforeEach(() => { vi.clearAllMocks(); vi.mocked(getDatabase).mockResolvedValue({ select } as unknown as Awaited<ReturnType<typeof getDatabase>>); });
  it("excludes containers at the shared selection seam used for targets and progress denominator", async () => {
    select.mockResolvedValue([{ id: "action", title: "可执行行动", status: "not_started", is_optional: 0 }]);
    expect(await projectScheduleRepository.listProjectNodes("p")).toEqual([{ id: "action", title: "可执行行动", status: "not_started", isOptional: false }]);
    expect(select).toHaveBeenCalledWith(expect.stringContaining("n.node_type <> 'container'"), ["p"]);
  });
  it("does not seed a completed container as a completed action", async () => {
    select.mockResolvedValueOnce([]).mockResolvedValueOnce([{ id: "completed-action" }]);
    expect(await projectScheduleRepository.findStartNodeIds("p", "2026-10-19")).toEqual(["completed-action"]);
    expect(select.mock.calls[1][0]).toContain("n.node_type <> 'container'");
  });
});
