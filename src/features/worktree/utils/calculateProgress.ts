import type { ProgressMode, WorkNode } from "../types";

type ProgressNode = Pick<
  WorkNode,
  "id" | "status" | "weight" | "includeInProgress"
>;

function safeWeight(weight: number): number {
  return Number.isInteger(weight) && weight > 0 ? weight : 1;
}

export function calculateProgress(nodes: ProgressNode[], mode: ProgressMode): number {
  const included = nodes.filter(
    (node) => node.includeInProgress && node.status !== "skipped"
  );
  if (included.length === 0) return 0;

  const denominator =
    mode === "weighted"
      ? included.reduce((sum, node) => sum + safeWeight(node.weight), 0)
      : included.length;
  const completed =
    mode === "weighted"
      ? included.reduce(
          (sum, node) =>
            sum + (node.status === "completed" ? safeWeight(node.weight) : 0),
          0
        )
      : included.filter((node) => node.status === "completed").length;

  if (denominator <= 0) return 0;
  return Math.max(0, Math.min(100, Math.round((completed / denominator) * 100)));
}
