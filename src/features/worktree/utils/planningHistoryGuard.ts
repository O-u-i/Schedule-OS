import type { WorkTreeGraph } from "../types";

export const PLANNING_HISTORY_NOTICE = "此工作树已关联计划层级、投入或执行证据。为保护这些记录，旧整图撤销 / 重做暂不可用；请在目标大纲逐项修改，画布移动仍可保存。";

export function hasPlanningHistory(graph: WorkTreeGraph | null): boolean {
  return Boolean(graph?.nodes.some((node) => node.nodeType === "container" || node.parentId || node.plannedStart || node.plannedEnd || node.estimateMinutes != null || node.acceptanceCriteria || node.hasPlanningReferences));
}
