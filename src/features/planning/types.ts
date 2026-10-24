export interface Goal {
  id: string; parent_id: string | null; title: string; description: string; success_criteria: string;
  planned_start: string | null; planned_end: string | null; hard_deadline: string | null;
  priority: "low" | "normal" | "high"; status: "draft" | "active" | "achieved" | "paused" | "archived";
}
export interface PlanProject { id: string; name: string; description: string; goal_id: string | null; status: string; archived_at: string | null; custom_color: string; current_progress: number; }
export interface PlanNode {
  id: string; project_id: string; tree_id: string; parent_id: string | null; title: string; description: string;
  status: "not_started" | "in_progress" | "completed" | "blocked" | "skipped"; node_type: string;
  planned_start: string | null; planned_end: string | null; deadline: string | null; estimate_minutes: number | null;
  appointment_start_minute?: number | null;
  /** Editable reference placement, never an execution schedule or deadline. */
  reference_date?: string | null;
  /** Read-only diagnostic; raw metadata is never rewritten by snapshot reads. */
  metadata_warning?: string;
  acceptance_criteria: string; scheduled_date: string | null; include_in_progress: number | boolean;
}
export interface Commitment { id: string; node_id: string; week_start: string; planned_minutes: number | null; status: "proposed" | "adopted" | "released"; }
export interface WeekBudget { week_start: string; capacity_minutes: number | null; note: string; }
export interface FixedConstraint { id: string; title: string; day_of_week: number; start_minute: number; end_minute: number; start_date: string | null; end_date: string | null; status: "active" | "inactive"; }
export interface PlanEvidence { id: string; node_id: string | null; schedule_id: string | null; locator: string; note: string; source: string; verification: "pending" | "accepted" | "rejected"; recorded_at: string; }
export interface PlanSnapshot {
  master_id: string; revision: number; exported_at: string; exchange_directory: string | null; snapshot_stale: boolean;
  goals: Goal[]; projects: PlanProject[]; nodes: PlanNode[]; commitments: Commitment[]; budgets: WeekBudget[]; constraints: FixedConstraint[]; evidence: PlanEvidence[];
}
export type Entity = "goal" | "project" | "node" | "commitment" | "budget" | "constraint" | "evidence";
export interface PlanOperation { entity: Entity; action: "upsert" | "append"; id: string; data: Record<string, unknown>; }
export interface PlanPackage { protocol_version: 1; package_id: string; master_id: string; base_revision: number; source: "manual" | "codex"; summary: string; operations: PlanOperation[]; }
export interface PackagePreview {
  preview_token: string; package_id: string; summary: string; base_revision: number; current_revision: number; already_applied: boolean;
  // Older previews remain reviewable as field diffs, but cannot be visualized by
  // combining raw rows with a newer master. The desktop supplies both fields.
  master_id?: string; candidate_snapshot?: PlanSnapshot | null;
  changes: { entity: Entity; action: string; id: string; label: string; before?: Record<string, unknown> | null; after?: Record<string, unknown> | null }[];
  risks: string[]; requires_confirmation: boolean;
}
export interface IncomingPackage { master_id?: string; base_revision?: number; name: string; valid: boolean; error: string | null; package_id: string | null; summary: string | null; already_applied: boolean; }
export interface PackageCatalog { exchange_directory: string | null; packages: IncomingPackage[]; snapshot_stale: boolean; }
export interface ApplyResult { package_id: string; already_applied: boolean; revision: number; snapshot_stale: boolean; export_error: string | null; }
