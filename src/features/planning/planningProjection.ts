import type { PlanNode, PlanSnapshot } from "./types";
import {
  comparePlanNodes, includeNodeAncestors, nodeInWindow, observationWindow,
  partitionFocusNodes, referenceAnchor, type Horizon
} from "./viewDomain";

export type PlanView = "focus" | "outline" | "timeline" | "weekly";

interface ViewOptions {
  view: PlanView;
  today: string;
  horizon: Horizon | "all";
  liveMaster: boolean;
  showArchivedReferences: boolean;
  scope: string;
  projectFolderIds: Record<string, string>;
  search: string;
}

/** Weekly reference consumes appointments and constraints directly, not the action tree. */
export function projectPlanView(snapshot: PlanSnapshot | null, options: ViewOptions) {
  const { view, today, horizon, liveMaster, showArchivedReferences, scope, projectFolderIds, search } = options;
  const source = view === "weekly" ? null : snapshot;
  const goals = source?.goals.filter(goal => goal.status !== "archived") ?? [];
  const activeGoalIds = new Set(goals.map(goal => goal.id));
  const scopedGoalIds = new Set<string>();
  if (!liveMaster && scope !== "goals" && activeGoalIds.has(scope)) {
    const children = new Map<string, string[]>();
    for (const goal of goals) {
      if (!goal.parent_id) continue;
      const ids = children.get(goal.parent_id) ?? [];
      ids.push(goal.id);
      children.set(goal.parent_id, ids);
    }
    scopedGoalIds.add(scope);
    for (const id of scopedGoalIds) {
      for (const child of children.get(id) ?? []) scopedGoalIds.add(child);
    }
  }
  const scopedGoals = scope === "goals" ? goals : goals.filter(goal => scopedGoalIds.has(goal.id))
    .map(goal => goal.id === scope ? { ...goal, parent_id: null } : goal);
  const scopedProjects = source?.projects.filter(project => {
    if (project.archived_at && (!showArchivedReferences || view === "focus")) return false;
    if (liveMaster) return scope === "goals" || projectFolderIds[project.id] === scope;
    return project.goal_id && (scope === "goals" ? activeGoalIds : scopedGoalIds).has(project.goal_id);
  }) ?? [];
  const projectIds = new Set(scopedProjects.map(project => project.id));
  const query = search.toLocaleLowerCase();
  let metadataWarningCount = 0;
  const outlineNodes = source?.nodes.filter(node => {
    if (!projectIds.has(node.project_id)) return false;
    if (node.metadata_warning) metadataWarningCount++;
    return !query || `${node.title} ${node.description}`.toLocaleLowerCase().includes(query);
  }) ?? [];

  const allDates = view !== "focus" && horizon === "all";
  const dateWindow = observationWindow(today, view === "focus" || horizon === "all" ? "7d" : horizon);
  if (allDates) {
    let anchored = false;
    for (const node of outlineNodes) {
      const date = referenceAnchor(node);
      if (!date || node.node_type === "container") continue;
      if (!anchored || date < dateWindow.start) dateWindow.start = date;
      if (!anchored || date > dateWindow.end) dateWindow.end = date;
      anchored = true;
    }
  }
  const nodes = allDates ? outlineNodes : outlineNodes.filter(node => nodeInWindow(node, dateWindow, view !== "focus"));
  const explorerNodes = view === "outline" && source ? includeNodeAncestors(nodes, source.nodes) : [];
  const displayNodes = explorerNodes.slice().sort(comparePlanNodes);
  const focusNodes = partitionFocusNodes(view === "focus" ? nodes.sort(comparePlanNodes) : [], today, dateWindow);
  const focusReferences: PlanNode[] = [];
  if (view === "focus" && source) {
    const projects = new Map(source.projects.map(project => [project.id, project]));
    for (const node of source.nodes) {
      const date = referenceAnchor(node);
      if (node.node_type === "container" || !date || date < today || date > dateWindow.end) continue;
      const project = projects.get(node.project_id);
      if (project?.goal_id && activeGoalIds.has(project.goal_id) && (project.archived_at || node.reference_date)) {
        focusReferences.push(node);
      }
    }
    focusReferences.sort(comparePlanNodes);
  }
  return { goals, scopedGoals, scopedProjects, metadataWarningCount, outlineNodes, dateWindow, nodes, explorerNodes, displayNodes, focusNodes, focusReferences };
}

/** Resolve against the full snapshot so filtered-out ancestors still appear in hints. */
export function timelinePathFor(snapshot: PlanSnapshot) {
  const projects = new Map(snapshot.projects.map(project => [project.id, project]));
  const goals = new Map(snapshot.goals.map(goal => [goal.id, goal]));
  const nodes = new Map(snapshot.nodes.map(node => [node.id, node]));
  return (node: PlanNode) => {
    const project = projects.get(node.project_id);
    const visited = new Set([node.id]);
    const ancestors: string[] = [];
    let parent = node.parent_id && nodes.get(node.parent_id);
    while (parent && !visited.has(parent.id)) {
      ancestors.push(parent.title);
      visited.add(parent.id);
      parent = parent.parent_id && nodes.get(parent.parent_id);
    }
    const directions: string[] = [];
    let goal = project?.goal_id && goals.get(project.goal_id);
    while (goal && !visited.has(goal.id)) {
      directions.push(goal.title);
      visited.add(goal.id);
      goal = goal.parent_id && goals.get(goal.parent_id);
    }
    return [...directions.reverse(), project?.name, ...ancestors.reverse(), node.title].filter(Boolean).join(" / ");
  };
}
