import type { PlanOperation } from "./types";

const MAX_BYTES = 2 * 1024 * 1024;
const entities = new Set(["goal", "project", "node", "commitment", "budget", "constraint", "evidence"]);

// This is only friendly input screening. The desktop still validates every
// field, relationship and revision inside its existing preview transaction.
export async function readOperationFile(file: File): Promise<PlanOperation[]> {
  if (file.size > MAX_BYTES) throw new Error("候选操作文件不能超过 2 MiB。");
  let value: unknown;
  try { value = JSON.parse(await file.text()); }
  catch (cause) {
    if (cause instanceof SyntaxError) throw new Error("候选操作文件不是有效的 JSON。");
    throw new Error("无法读取候选操作文件，请重新选择。");
  }
  if (!Array.isArray(value)) throw new Error("仅接受顶层操作数组；完整计划包请放入交换目录，不会重新绑定旧版本。");
  if (!value.length || value.length > 1000) throw new Error("候选操作文件必须包含 1–1000 项操作。");
  const object = (item: unknown): item is Record<string, unknown> => item !== null && typeof item === "object" && !Array.isArray(item);
  for (const item of value) {
    if (!object(item) || Object.keys(item).some(key => !["entity", "action", "id", "data"].includes(key)) ||
      typeof item.entity !== "string" || !entities.has(item.entity) ||
      item.action !== (item.entity === "evidence" ? "append" : "upsert") ||
      typeof item.id !== "string" || !item.id.trim() || item.id.length > 128 || Array.from(item.id).some(character => character === "/" || character === "\\" || character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127) || !object(item.data)) {
      throw new Error("候选操作格式无效：每项仅允许 entity、action、id 和 data，且必须符合计划操作格式。");
    }
  }
  return value as PlanOperation[];
}
