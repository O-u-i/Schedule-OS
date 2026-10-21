import { describe, expect, it } from "vitest";
import { readOperationFile } from "./operationFile";

function candidate(id: string): File {
  const content = JSON.stringify([{ entity: "goal", action: "upsert", id, data: { title: "待审方向" } }]);
  return { size: new TextEncoder().encode(content).length, text: async () => content } as File;
}

describe("candidate operation identifiers", () => {
  it.each(["goal-1", "方向-一", "a".repeat(128)])("keeps valid and Unicode identifier %s unchanged", async id => {
    expect((await readOperationFile(candidate(id)))[0].id).toBe(id);
  });

  it.each(["", "  ", "a/b", "a\\b", "a\u0000b", "a\tb", "a\u001fb", "a\u007fb", "a".repeat(129)])("rejects paths, controls and invalid lengths: %j", async id => {
    await expect(readOperationFile(candidate(id))).rejects.toThrow("候选操作格式无效");
  });
});
