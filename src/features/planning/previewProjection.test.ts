import { describe, expect, it } from "vitest";
import { projectPreview } from "./previewProjection";
import type { Entity, PackagePreview, PlanSnapshot } from "./types";

function emptySnapshot(): PlanSnapshot {
  return { master_id: "synthetic-master", revision: 7, exported_at: "2026-10-19T12:00:00Z", exchange_directory: null, snapshot_stale: true, goals: [], projects: [], nodes: [], commitments: [], budgets: [], constraints: [], evidence: [] };
}
function preview(changes: PackagePreview["changes"] = []): PackagePreview {
  return { preview_token: "synthetic-token", package_id: "synthetic-package", summary: "Synthetic candidate", base_revision: 7, current_revision: 7, already_applied: false, changes, risks: [], requires_confirmation: false };
}
const rows: Record<Entity, Record<string, unknown>> = {
  goal: { id: "g", parent_id: null, title: "Synthetic goal", description: "", success_criteria: "Synthetic criterion", planned_start: null, planned_end: null, hard_deadline: null, priority: "normal", status: "draft" },
  project: { id: "p", name: "Synthetic project", description: "", goal_id: "g", status: "active", archived_at: null, custom_color: "#123456", current_progress: 0 },
  node: { id: "n", project_id: "p", tree_id: "t", parent_id: null, title: "Synthetic action", description: "", status: "not_started", node_type: "task", planned_start: null, planned_end: null, deadline: null, estimate_minutes: null, acceptance_criteria: "", scheduled_date: null, include_in_progress: 1 },
  commitment: { id: "c", node_id: "n", week_start: "2026-10-19", planned_minutes: null, status: "proposed" },
  budget: { week_start: "2026-10-19", capacity_minutes: null, note: "Synthetic unknown capacity" },
  constraint: { id: "f", title: "Synthetic fixed interval", day_of_week: 1, start_minute: 540, end_minute: 600, start_date: null, end_date: null, status: "active" },
  evidence: { id: "e", node_id: "n", schedule_id: null, locator: "", note: "Synthetic unverified evidence", source: "manual", verification: "pending", recorded_at: "2026-10-19T12:00:00Z" }
};
function change(entity: Entity, after = structuredClone(rows[entity])): PackagePreview["changes"][number] {
  return { entity, action: entity === "evidence" ? "append" : "upsert", id: String(entity === "budget" ? after.week_start : after.id), label: "Synthetic row", after };
}

describe("read-only candidate projection", () => {
  it("returns a detached empty snapshot at the unchanged revision", () => {
    const snapshot = emptySnapshot();
    const projected = projectPreview(snapshot, preview());
    expect(projected).toEqual(snapshot);
    expect(projected).not.toBe(snapshot);
    for (const key of ["goals", "projects", "nodes", "commitments", "budgets", "constraints", "evidence"] as const) expect(projected?.[key]).not.toBe(snapshot[key]);
  });
  it("projects new goals, projects, grouped actions and commitments without adopting them", () => {
    const parent = { ...rows.node, id: "group", node_type: "container", include_in_progress: 0 };
    const child = { ...rows.node, parent_id: "group" };
    const result = projectPreview(emptySnapshot(), preview([change("goal"), change("project"), change("node", parent), change("node", child), change("commitment"), change("constraint")]));
    expect(result?.goals[0]).toEqual(rows.goal);
    expect(result?.projects[0].goal_id).toBe("g");
    expect(result?.nodes.map((node) => [node.id, node.project_id, node.parent_id, node.node_type])).toEqual([["group", "p", null, "container"], ["n", "p", "group", "task"]]);
    expect(result?.commitments[0].node_id).toBe("n");
    expect(result?.constraints[0]).toEqual(rows.constraint);
    expect(result?.revision).toBe(7);
  });
  it("replaces existing rows by identity without retaining stale fields or mutating either input", () => {
    const snapshot = emptySnapshot();
    snapshot.goals = [{ ...rows.goal, title: "Old synthetic title" } as PlanSnapshot["goals"][number]];
    const after = { ...rows.goal, title: "New synthetic title", description: "", updated_at: "2026-10-19" };
    const candidate = preview([change("goal", after)]);
    const originalSnapshot = structuredClone(snapshot), originalPreview = structuredClone(candidate);
    const result = projectPreview(snapshot, candidate)!;
    expect(result.goals).toHaveLength(1);
    expect(result.goals[0]).toEqual(after);
    result.goals[0].title = "Only the detached view changes";
    expect(snapshot).toEqual(originalSnapshot);
    expect(candidate).toEqual(originalPreview);
  });
  it("keys budgets by week_start and preserves explicit null capacity and estimates", () => {
    const snapshot = emptySnapshot();
    snapshot.budgets = [{ week_start: "2026-10-19", capacity_minutes: 120, note: "Old capacity" }];
    const result = projectPreview(snapshot, preview([change("budget"), change("commitment"), change("budget", { ...rows.budget, week_start: "2026-10-26", capacity_minutes: 0 })]));
    expect(result?.budgets).toEqual([rows.budget, { ...rows.budget, week_start: "2026-10-26", capacity_minutes: 0 }]);
    expect(result?.commitments[0].planned_minutes).toBeNull();
    expect(snapshot.budgets[0].capacity_minutes).toBe(120);
  });
  it("appends detached evidence by id without certifying pending evidence", () => {
    const snapshot = emptySnapshot();
    snapshot.evidence = [{ ...rows.evidence, id: "existing-evidence" } as PlanSnapshot["evidence"][number]];
    const result = projectPreview(snapshot, preview([change("evidence")]));
    expect(result?.evidence.map((item) => item.id)).toEqual(["existing-evidence", "e"]);
    expect(result?.evidence[1].verification).toBe("pending");
    expect(result?.evidence[0]).not.toBe(snapshot.evidence[0]);
  });
  it.each([
    { current_revision: 8 }, { base_revision: 6 }, { already_applied: true },
    { base_revision: 8, current_revision: 8 }, { base_revision: NaN, current_revision: NaN }
  ])("rejects stale or already-applied previews: %j", (patch) => {
    expect(projectPreview(emptySnapshot(), { ...preview(), ...patch })).toBeNull();
  });
  it.each(Object.keys(rows) as Entity[])("rejects incomplete or mismatched %s after rows without merging before data", (entity) => {
    const full = change(entity);
    const incomplete = { ...full, before: rows[entity], after: entity === "budget" ? { week_start: full.id } : { id: full.id } };
    expect(projectPreview(emptySnapshot(), preview([incomplete]))).toBeNull();
    expect(projectPreview(emptySnapshot(), preview([{ ...full, id: "different-id" }]))).toBeNull();
    expect(projectPreview(emptySnapshot(), preview([{ ...full, after: null }]))).toBeNull();
    expect(projectPreview(emptySnapshot(), preview([{ ...full, after: undefined }]))).toBeNull();
  });
  it("rejects raw node rows that lack the snapshot project and schedule projection", () => {
    const raw = { ...rows.node };
    delete raw.project_id; delete raw.scheduled_date;
    expect(projectPreview(emptySnapshot(), preview([change("node", raw)]))).toBeNull();
  });
  it("rejects invalid field types, unsupported actions and unknown entities", () => {
    expect(projectPreview(emptySnapshot(), preview([change("budget", { ...rows.budget, capacity_minutes: "unknown" })]))).toBeNull();
    expect(projectPreview(emptySnapshot(), preview([{ ...change("goal"), action: "delete" }]))).toBeNull();
    expect(projectPreview(emptySnapshot(), preview([{ ...change("goal"), entity: "constructor" as Entity }]))).toBeNull();
  });
  it("does not overwrite append-only evidence already present in the snapshot", () => {
    const snapshot = emptySnapshot();
    snapshot.evidence = [rows.evidence as unknown as PlanSnapshot["evidence"][number]];
    expect(projectPreview(snapshot, preview([change("evidence", { ...rows.evidence, note: "Changed existing evidence" })]))).toBeNull();
  });
});