import { beforeEach, describe, expect, it, vi } from "vitest";

const { execute } = vi.hoisted(() => ({ execute: vi.fn() }));
vi.mock("./client", () => ({ getDatabase: async () => ({ execute }) }));

import { projectRepository } from "./projectRepository";

describe("projectRepository.restore", () => {
  beforeEach(() => execute.mockReset().mockResolvedValue({ rowsAffected: 1 }));

  it("restores only an archived project and updates its timestamp", async () => {
    await projectRepository.restore("archived-project");
    expect(execute).toHaveBeenCalledWith(
      expect.stringContaining("WHERE id = $2 AND archived_at IS NOT NULL"),
      [expect.any(String), "archived-project"]
    );
  });

  it("reports a missing project instead of silently succeeding", async () => {
    execute.mockResolvedValue({ rowsAffected: 0 });
    await expect(projectRepository.restore("missing-project")).rejects.toThrow("恢复项目失败。");
  });
});
