import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const repository = vi.hoisted(() => ({
  listRange: vi.fn(),
  listToday: vi.fn(),
  get: vi.fn(),
  findByProjectDate: vi.fn(),
  findPreviousActual: vi.fn(),
  findStartNodeIds: vi.fn(),
  listProjectNodes: vi.fn(),
  create: vi.fn(),
  update: vi.fn(),
  submitActual: vi.fn(),
  cancel: vi.fn(),
  reactivate: vi.fn(),
  resetProjectProgress: vi.fn()
}));

const publishDataChanged = vi.hoisted(() => vi.fn());

vi.mock("../../infrastructure/database/projectScheduleRepository", () => ({
  projectScheduleRepository: repository
}));
vi.mock("../../infrastructure/events/dataChangeBus", () => ({
  publishDataChanged
}));

import { scheduleService } from "./scheduleService";

describe("schedule service", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 6, 27, 12));
    repository.findStartNodeIds.mockResolvedValue([]);
    repository.listProjectNodes.mockResolvedValue([]);
  });

  afterEach(() => vi.useRealTimers());

  it("returns an existing schedule instead of creating a duplicate", async () => {
    repository.findByProjectDate.mockResolvedValue({ id: "existing" });
    await expect(
      scheduleService.create({
        projectId: "project",
        scheduledDate: "2026-07-27",
        startProgress: 20,
        targetProgress: 40,
        note: ""
      })
    ).resolves.toBe("existing");
    expect(repository.create).not.toHaveBeenCalled();
  });

  it("creates a normalized planned schedule and publishes invalidation", async () => {
    repository.findByProjectDate.mockResolvedValue(null);
    repository.listProjectNodes.mockResolvedValue([
      { id: "a", title: "A", status: "not_started", isOptional: false }
    ]);
    repository.create.mockResolvedValue("created");
    await expect(
      scheduleService.create({
        projectId: "project",
        scheduledDate: "2026-07-28",
        startProgress: 20,
        targetProgress: 40,
        note: "  milestone  ",
        targetNodeIds: ["a"]
      })
    ).resolves.toBe("created");
    expect(repository.create).toHaveBeenCalledWith(
      expect.objectContaining({ note: "milestone" })
    );
    expect(publishDataChanged).toHaveBeenCalledWith("schedule", "created");
  });

  it("stores concrete target nodes and derives the progress projection", async () => {
    repository.findStartNodeIds.mockResolvedValue(["a"]);
    repository.listProjectNodes.mockResolvedValue([
      { id: "a", title: "A", status: "completed", isOptional: false },
      { id: "b", title: "B", status: "not_started", isOptional: false }
    ]);
    repository.findByProjectDate.mockResolvedValue(null);
    repository.create.mockResolvedValue("created");
    await scheduleService.create({
      projectId: "project",
      scheduledDate: "2026-07-28",
      startProgress: 0,
      targetProgress: 0,
      note: "",
      targetNodeIds: ["b"]
    });
    expect(repository.create).toHaveBeenCalledWith(
      expect.objectContaining({
        startNodeIds: ["a"],
        targetNodeIds: ["b"],
        startProgress: 50,
        targetProgress: 100
      })
    );
  });

  it("rejects actual progress for a future schedule", async () => {
    await expect(
      scheduleService.submitActual("schedule", "2026-07-28", {})
    ).rejects.toThrow("未来日期");
    expect(repository.submitActual).not.toHaveBeenCalled();
  });

  it("allows the actual snapshot to fall below the inherited start and syncs statuses", async () => {
    repository.get.mockResolvedValue({
      id: "schedule",
      projectId: "project",
      startNodeIds: ["a"]
    });
    repository.listProjectNodes.mockResolvedValue([
      { id: "a", title: "A", status: "completed", isOptional: false },
      { id: "b", title: "B", status: "not_started", isOptional: false }
    ]);
    repository.submitActual.mockResolvedValue(undefined);
    await scheduleService.submitActual("schedule", "2026-07-27", {
      a: "not_started",
      b: "completed"
    });
    expect(repository.submitActual).toHaveBeenCalledWith(
      "schedule",
      50,
      ["b"],
      { a: "not_started", b: "completed" }
    );
    expect(publishDataChanged).toHaveBeenCalledWith("progress", "schedule");
  });

  it("recomputes and saves a planned schedule start snapshot", async () => {
    repository.get.mockResolvedValue({
      id: "schedule",
      projectId: "project",
      scheduledDate: "2026-07-27",
      startNodeIds: ["a"]
    });
    repository.listProjectNodes.mockResolvedValue([
      { id: "a", title: "A", status: "completed", isOptional: false },
      { id: "b", title: "B", status: "completed", isOptional: false },
      { id: "c", title: "C", status: "not_started", isOptional: false }
    ]);
    await scheduleService.update("schedule", {
      startProgress: 0,
      targetProgress: 0,
      note: "",
      startNodeIds: ["b"],
      targetNodeIds: ["c"]
    });
    expect(repository.update).toHaveBeenCalledWith("schedule", expect.objectContaining({
      startNodeIds: ["b"],
      targetNodeIds: ["c"],
      startProgress: 33,
      targetProgress: 67
    }));
  });

  it("resets project progress and invalidates schedule and work tree views", async () => {
    repository.resetProjectProgress.mockResolvedValue(undefined);
    await scheduleService.resetProjectProgress("project");
    expect(repository.resetProjectProgress).toHaveBeenCalledWith("project");
    expect(publishDataChanged).toHaveBeenCalledWith("schedule", "project");
    expect(publishDataChanged).toHaveBeenCalledWith("worktree", "project");
    expect(publishDataChanged).toHaveBeenCalledWith("progress", "project");
  });
});
