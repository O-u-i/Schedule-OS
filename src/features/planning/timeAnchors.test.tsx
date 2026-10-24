import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { I18nProvider } from "../../shared/i18n";
import { PlanEditor } from "./PlanEditor";
import { PlanningPage } from "./PlanningPage";
import { PlanCandidatePreview } from "./PlanCandidatePreview";
import { planService } from "./planService";
import type { PlanNode, PlanSnapshot } from "./types";

vi.mock("./planService", () => ({ planService: { read: vi.fn(), listPackages: vi.fn(), previewManual: vi.fn(), apply: vi.fn(), exportSnapshot: vi.fn() } }));
vi.mock("../../infrastructure/events/dataChangeBus", () => ({ subscribeDataChanged: vi.fn(async () => vi.fn()) }));
const makeNode = (id: string, minute: number): PlanNode => ({ id, project_id: "p", tree_id: "t", parent_id: null, title: id, description: "", acceptance_criteria: "", status: "not_started", node_type: "task", planned_start: "2026-10-19", planned_end: null, deadline: null, scheduled_date: null, estimate_minutes: null, include_in_progress: 0, appointment_start_minute: minute });
const snapshot: PlanSnapshot = { master_id: "synthetic", revision: 1, exported_at: "2026-10-19", exchange_directory: null, snapshot_stale: false, goals: [{ id: "g", parent_id: null, title: "demo goal", description: "", success_criteria: "", planned_start: null, planned_end: null, hard_deadline: null, priority: "normal", status: "active" }], projects: [{ id: "p", name: "demo", description: "", goal_id: "g", status: "active", archived_at: null, custom_color: "#000", current_progress: 0 }], nodes: [makeNode("late", 840), makeNode("early", 540)], commitments: [], budgets: [{ week_start: "2026-10-19", capacity_minutes: 600, note: "" }], constraints: [], evidence: [] };
beforeEach(() => { vi.clearAllMocks(); localStorage.clear(); vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date(2026, 9, 19, 12)); vi.mocked(planService.read).mockResolvedValue(structuredClone(snapshot)); vi.mocked(planService.listPackages).mockResolvedValue({ exchange_directory: null, packages: [], snapshot_stale: false }); });
afterEach(() => { vi.useRealTimers(); localStorage.clear(); });

describe("start-only appointments", () => {
  it("edits a real start time without inventing an end or duration", async () => {
    const onPreview = vi.fn(async () => undefined); const user = userEvent.setup();
    render(<PlanEditor target={{ kind: "node", value: snapshot.nodes[1] }} snapshot={snapshot} today="2026-10-19" busy={false} onClose={vi.fn()} onPreview={onPreview} />);
    expect(screen.getByLabelText("固定开始时间（可留空）")).toHaveValue("09:00");
    fireEvent.change(screen.getByLabelText("固定开始时间（可留空）"), { target: { value: "14:00" } });
    await user.click(screen.getByRole("button", { name: "预览变更" }));
    await waitFor(() => expect(onPreview).toHaveBeenCalledWith("编辑行动", [expect.objectContaining({ data: expect.objectContaining({ appointment_start_minute: 840, planned_end: null, estimate_minutes: null }) })]));
  });
  it("rejects a start time without a date and can explicitly clear it", async () => {
    const onPreview = vi.fn(async () => undefined); const user = userEvent.setup();
    render(<PlanEditor target={{ kind: "node", value: snapshot.nodes[1] }} snapshot={snapshot} today="2026-10-19" busy={false} onClose={vi.fn()} onPreview={onPreview} />);
    fireEvent.change(screen.getByLabelText("计划开始"), { target: { value: "" } });
    await user.click(screen.getByRole("button", { name: "预览变更" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("固定开始时间需要开始日期，结束日期只能留空或与开始日期相同。");
    expect(onPreview).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText("固定开始时间（可留空）"), { target: { value: "" } });
    await user.click(screen.getByRole("button", { name: "预览变更" }));
    await waitFor(() => expect(onPreview).toHaveBeenCalledWith("编辑行动", [expect.objectContaining({ data: expect.objectContaining({ appointment_start_minute: null }) })]));
  });
  it.each(["focus", "outline", "timeline"] as const)("shows ordered exact starts and an unknown end in %s", async view => {
    render(<MemoryRouter><PlanningPage view={view} /></MemoryRouter>);
    const selector = view === "timeline" ? ".plan-timeline-reference-card strong" : view === "focus" ? ".spring-check__label" : ".plan-action-title strong";
    await screen.findByText("early", { selector });
    const labels = Array.from(document.querySelectorAll(selector), item => item.textContent);
    expect(labels.indexOf("early")).toBeLessThan(labels.indexOf("late"));
    if (view === "focus") {
      expect(screen.getAllByRole("checkbox")).toHaveLength(2);
      expect(screen.queryByText(/09:00|14:00|结束时间待定/)).not.toBeInTheDocument();
    } else if (view === "timeline") {
      const cards = Array.from(document.querySelectorAll(".plan-timeline-reference-card"));
      expect(cards.map(card => card.querySelector("strong")?.textContent)).toEqual(["early", "late"]);
      expect(cards.some(card => /2026-10-19|09:00|14:00/.test(card.textContent ?? ""))).toBe(false);
      expect(cards[0].querySelector(".plan-path-hint")).toHaveAttribute("title", "demo goal / demo / early");
    } else {
      expect(screen.getAllByText(/09:00/).length).toBeGreaterThan(0);
      expect(screen.getAllByText(/14:00/).length).toBeGreaterThan(0);
      expect(screen.getAllByText(/结束时间待定/).length).toBeGreaterThan(0);
    }
  });
  it("localizes candidate time labels and flags unknown occupancy without writing", () => {
    localStorage.setItem("scheduleos.locale", "en");
    const preview = { preview_token: "token", package_id: "package", summary: "demo", master_id: snapshot.master_id, base_revision: 1, current_revision: 1, already_applied: false, changes: [], risks: [], requires_confirmation: true, candidate_snapshot: snapshot };
    const { container } = render(<I18nProvider><PlanCandidatePreview preview={preview} snapshot={snapshot} /></I18nProvider>);
    expect(screen.getByText(/2026-10-19 09:00/)).toHaveTextContent("End time not set");
    expect(screen.getByText("Capacity not verified")).toBeInTheDocument();
    expect(container.textContent).not.toMatch(/[\u3400-\u9fff]/);
    expect(planService.apply).not.toHaveBeenCalled();
  });
});
