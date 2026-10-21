import { validAppointment } from "./viewDomain";
import type { Entity, PackagePreview, PlanSnapshot } from "./types";

type Check = (value: unknown) => boolean;
const text: Check = (value) => typeof value === "string";
const nullableText: Check = (value) => value === null || text(value);
const integer: Check = (value) => typeof value === "number" && Number.isSafeInteger(value);
const nullableMinutes: Check = (value) => value === null || (integer(value) && (value as number) >= 0);
const oneOf = (...values: unknown[]): Check => (value) => values.includes(value);
const specs: Record<Entity, { collection: "goals" | "projects" | "nodes" | "commitments" | "budgets" | "constraints" | "evidence"; fields: Record<string, Check> }> = {
  goal: { collection: "goals", fields: { id: text, parent_id: nullableText, title: text, description: text, success_criteria: text, planned_start: nullableText, planned_end: nullableText, hard_deadline: nullableText, priority: oneOf("low", "normal", "high"), status: oneOf("draft", "active", "achieved", "paused", "archived") } },
  project: { collection: "projects", fields: { id: text, name: text, description: text, goal_id: nullableText, status: text, archived_at: nullableText, custom_color: text, current_progress: integer } },
  node: { collection: "nodes", fields: { id: text, project_id: text, tree_id: text, parent_id: nullableText, title: text, description: text, status: oneOf("not_started", "in_progress", "completed", "blocked", "skipped"), node_type: text, planned_start: nullableText, planned_end: nullableText, deadline: nullableText, estimate_minutes: nullableMinutes, acceptance_criteria: text, scheduled_date: nullableText, include_in_progress: oneOf(0, 1, false, true) } },
  commitment: { collection: "commitments", fields: { id: text, node_id: text, week_start: text, planned_minutes: nullableMinutes, status: oneOf("proposed", "adopted", "released") } },
  budget: { collection: "budgets", fields: { week_start: text, capacity_minutes: nullableMinutes, note: text } },
  constraint: { collection: "constraints", fields: { id: text, title: text, day_of_week: integer, start_minute: integer, end_minute: integer, start_date: nullableText, end_date: nullableText, status: oneOf("active", "inactive") } },
  evidence: { collection: "evidence", fields: { id: text, node_id: nullableText, schedule_id: nullableText, locator: text, note: text, source: text, verification: oneOf("pending", "accepted", "rejected"), recorded_at: text } }
};

/** Display only: does not authenticate a master, simulate triggers, or authorize adoption. */
export function projectPreview(snapshot: PlanSnapshot, preview: PackagePreview): PlanSnapshot | null {
  if (!integer(snapshot.revision) || snapshot.revision < 0 || snapshot.revision !== preview.current_revision || snapshot.revision !== preview.base_revision || preview.already_applied || !Array.isArray(preview.changes)) return null;
  const result = structuredClone(snapshot);
  for (const change of preview.changes) {
    if (!change || !Object.hasOwn(specs, change.entity)) return null;
    const spec = specs[change.entity];
    const after = change.after;
    const key = change.entity === "budget" ? "week_start" : "id";
    if (change.action !== (change.entity === "evidence" ? "append" : "upsert") || !after || Array.isArray(after) || typeof after !== "object" || typeof change.id !== "string" || !change.id.trim() || after[key] !== change.id || !Object.entries(spec.fields).every(([field, check]) => Object.hasOwn(after, field) && check(after[field]))) return null;
    if (change.entity === "node" && !validAppointment(after as unknown as PlanSnapshot["nodes"][number])) return null;
    const target = result[spec.collection] as unknown as Record<string, unknown>[];
    const index = target.findIndex((row) => row[key] === change.id);
    // Evidence is append-only; a replay should already have been rejected above.
    if (change.entity === "evidence" && index !== -1) return null;
    const row = structuredClone(after);
    if (index === -1) target.push(row); else target[index] = row;
  }
  return result;
}