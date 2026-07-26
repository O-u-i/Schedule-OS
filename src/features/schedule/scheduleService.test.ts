import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const repository = vi.hoisted(() => ({
  listRange: vi.fn(),
  listToday: vi.fn(),
  get: vi.fn(),
  findByProjectDate: vi.fn(),
  create: vi.fn(),
  update: vi.fn(),
  submitActual: vi.fn(),
  cancel: vi.fn(),
  reactivate: vi.fn()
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
    repository.create.mockResolvedValue("created");
    await expect(
      scheduleService.create({
        projectId: "project",
        scheduledDate: "2026-07-28",
        startProgress: 20,
        targetProgress: 40,
        note: "  milestone  "
      })
    ).resolves.toBe("created");
    expect(repository.create).toHaveBeenCalledWith(
      expect.objectContaining({ note: "milestone" })
    );
    expect(publishDataChanged).toHaveBeenCalledWith("schedule", "created");
  });

  it("rejects actual progress for a future schedule", async () => {
    await expect(
      scheduleService.submitActual("schedule", "2026-07-28", 50)
    ).rejects.toThrow("未来日期");
    expect(repository.submitActual).not.toHaveBeenCalled();
  });

  it("accepts a regressed actual progress on the scheduled day", async () => {
    repository.submitActual.mockResolvedValue(undefined);
    await scheduleService.submitActual("schedule", "2026-07-27", 10);
    expect(repository.submitActual).toHaveBeenCalledWith("schedule", 10);
    expect(publishDataChanged).toHaveBeenCalledWith("progress", "schedule");
  });
});
