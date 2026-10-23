import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";
import { I18nProvider, useI18n } from "../../shared/i18n";
import { PlanCandidatePreview } from "./PlanCandidatePreview";
import { PlanEditor } from "./PlanEditor";
import { PlanningPage } from "./PlanningPage";
import { planService } from "./planService";
import { projectPreview } from "./previewProjection";
import type { PackagePreview, PlanNode, PlanSnapshot } from "./types";
import { appointmentLabel, capacitySummary, comparePlanNodes, hasUnknownAppointmentDuration, validAppointment } from "./viewDomain";

vi.mock("../../infrastructure/platform/localeService", () => ({ syncNativeLocale: vi.fn(async () => undefined) }));
vi.mock("./planService", () => ({ planService: { read: vi.fn(), listPackages: vi.fn(), previewManual: vi.fn(), apply: vi.fn(), exportSnapshot: vi.fn() } }));
vi.mock("../../infrastructure/events/dataChangeBus", () => ({ subscribeDataChanged: vi.fn(async () => vi.fn()) }));

const makeNode = (patch: Partial<PlanNode> = {}): PlanNode => ({ id: "n", project_id: "p", tree_id: "t", parent_id: null, title: "Synthetic action", description: "", status: "not_started", node_type: "task", planned_start: "2026-10-19", planned_end: null, deadline: null, estimate_minutes: null, acceptance_criteria: "", scheduled_date: null, include_in_progress: 0, ...patch });
const snapshot = (nodes: PlanNode[] = []): PlanSnapshot => ({ master_id: "synthetic-anchor-validation", revision: 1, exported_at: "2026-10-19", exchange_directory: null, snapshot_stale: false, goals: [{ id: "g", parent_id: null, title: "Synthetic goal", description: "", success_criteria: "", planned_start: null, planned_end: null, hard_deadline: null, priority: "normal", status: "active" }], projects: [{ id: "p", name: "Synthetic project", description: "", goal_id: "g", status: "active", archived_at: null, custom_color: "#000", current_progress: 0 }], nodes, commitments: [], budgets: [{ week_start: "2026-10-19", capacity_minutes: 600, note: "" }], constraints: [], evidence: [] });
const preview = (candidate: PlanSnapshot, changes: PackagePreview["changes"] = []): PackagePreview => ({ master_id: candidate.master_id, preview_token: "synthetic-token", package_id: "synthetic-package", summary: "Synthetic candidate", base_revision: 1, current_revision: 1, already_applied: false, changes, risks: [], requires_confirmation: true, candidate_snapshot: candidate });
const week = { start: "2026-10-19", end: "2026-10-25" };
function Diagnostic({ message }: { message: string }) { const { t } = useI18n(); return <output>{t(message)}</output>; }

beforeEach(() => { localStorage.clear(); vi.clearAllMocks(); vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date(2026, 9, 19, 12)); });
afterEach(() => { vi.useRealTimers(); localStorage.clear(); });

describe("independent start-only appointment boundaries", () => {
  it("accepts null/omitted old fields and the integer minute endpoints without inferring duration", () => {
    for (const value of [undefined, null, 0, 1439]) expect(validAppointment(makeNode({ appointment_start_minute: value }))).toBe(true);
    expect(appointmentLabel(makeNode(), "en")).toBeNull();
    expect(appointmentLabel(makeNode({ appointment_start_minute: 0 }), "en")).toBe("2026-10-19 00:00 · End time not set");
    expect(appointmentLabel(makeNode({ appointment_start_minute: 1439 }), "zh-CN")).toBe("2026-10-19 23:59 · 结束时间待定");
  });
  it("rejects invalid runtime minute values without coercion", () => {
    for (const value of [-1, 1440, 540.5, NaN, Infinity, "540", true, {}, []]) {
      const node = makeNode({ appointment_start_minute: value as number });
      expect(validAppointment(node), String(value)).toBe(false);
      expect(appointmentLabel(node, "en")).toBeNull();
      expect(projectPreview(snapshot(), preview(snapshot(), [{ entity: "node", action: "upsert", id: "n", label: "Synthetic", after: node as unknown as Record<string, unknown> }]))).toBeNull();
    }
  });
  it("requires a real calendar date when a minute is present", () => {
    for (const date of ["2026-02-30", "2026-13-01", "2026-00-01", "2026-10-00", "2026-10-32", "1900-02-29", "2100-02-29", "0000-01-01", "garbage"]) {
      expect(validAppointment(makeNode({ planned_start: date, appointment_start_minute: 540 })), date).toBe(false);
    }
    for (const date of ["2024-02-29", "2000-02-29", "2026-10-19", "0001-01-01", "0099-12-31"]) expect(validAppointment(makeNode({ planned_start: date, appointment_start_minute: 540 })), date).toBe(true);
  });
  it("rejects absent start and a multi-day end but accepts an equal single-day end", () => {
    expect(validAppointment(makeNode({ planned_start: null, appointment_start_minute: 540 }))).toBe(false);
    expect(validAppointment(makeNode({ planned_end: "2026-10-20", appointment_start_minute: 540 }))).toBe(false);
    expect(validAppointment(makeNode({ planned_end: "2026-10-19", appointment_start_minute: 540 }))).toBe(true);
  });
  it("rejects an impossible-date candidate instead of showing a trustworthy simulated outline", () => {
    const candidate = snapshot([makeNode({ planned_start: "2026-10-32", appointment_start_minute: 540 })]);
    render(<PlanCandidatePreview preview={preview(candidate)} snapshot={snapshot()} />);
    expect(screen.getByText("暂不能展示候选计划")).toBeInTheDocument();
    expect(screen.queryByRole("tab")).not.toBeInTheDocument();
  });
  it("refuses impossible-date display projection without mutating the source", () => {
    const master = snapshot();
    const after = makeNode({ planned_start: "2026-02-30", appointment_start_minute: 540 });
    expect(projectPreview(master, preview(master, [{ entity: "node", action: "upsert", id: "n", label: "Synthetic", after: after as unknown as Record<string, unknown> }]))).toBeNull();
    expect(master.nodes).toEqual([]);
  });
  it("keeps older snapshot candidate rows with omitted time usable", () => {
    const candidate = snapshot([makeNode()]);
    render(<I18nProvider><PlanCandidatePreview preview={preview(candidate)} snapshot={snapshot()} /></I18nProvider>);
    expect(screen.getByText("Synthetic action")).toBeInTheDocument();
    expect(screen.queryByText("暂不能展示候选计划")).not.toBeInTheDocument();
    expect(screen.getByText("模拟剩余 10 小时")).toBeInTheDocument();
    expect(hasUnknownAppointmentDuration(candidate.nodes, week)).toBe(false);
  });
  it("flags only active executable appointments in the current week and preserves unverified capacity", () => {
    const anchor = makeNode({ appointment_start_minute: 540 });
    expect(hasUnknownAppointmentDuration([anchor], week)).toBe(true);
    expect(capacitySummary(600, 0, 0, 0, hasUnknownAppointmentDuration([anchor], week))).toEqual({ status: "unverified", remainingMinutes: null, usableMinutes: 600 });
    for (const patch of [{ planned_start: "2026-10-18" }, { planned_start: "2026-10-26" }, { node_type: "container" }, { status: "completed" as const }, { status: "skipped" as const }]) expect(hasUnknownAppointmentDuration([makeNode({ ...patch, appointment_start_minute: 540 })], week)).toBe(false);
    expect(hasUnknownAppointmentDuration([makeNode({ planned_start: "2026-10-25", appointment_start_minute: 1439 })], week)).toBe(true);
    expect([makeNode({ id: "untimed" }), makeNode({ id: "late", appointment_start_minute: 1439 }), makeNode({ id: "early", appointment_start_minute: 0 })].sort(comparePlanNodes).map(node => node.id)).toEqual(["early", "late", "untimed"]);
  });
  it("preserves the edited minute and old missing-minute default when submitting ordinary fields", async () => {
    for (const minute of [540, undefined]) {
      const onPreview = vi.fn(async () => undefined);
      const node = makeNode({ appointment_start_minute: minute });
      const ui = render(<PlanEditor target={{ kind: "node", value: node }} snapshot={snapshot([node])} today="2026-10-19" busy={false} onClose={vi.fn()} onPreview={onPreview} />);
      fireEvent.change(screen.getByLabelText("名称"), { target: { value: "Synthetic rename" } });
      fireEvent.submit(ui.container.querySelector("form")!);
      await waitFor(() => expect(onPreview).toHaveBeenCalledTimes(1));
      expect(onPreview).toHaveBeenCalledWith("编辑行动", [expect.objectContaining({ data: expect.objectContaining({ title: "Synthetic rename", appointment_start_minute: minute ?? null, planned_end: null, estimate_minutes: null }) })]);
      ui.unmount();
    }
  });
  it("uses an explicit appointment date for Today without changing preserved legacy arrangements", async () => {
    const today = makeNode({ id: "today-anchor", title: "Today appointment", planned_start: "2026-10-19", scheduled_date: "2026-10-22", appointment_start_minute: 540 });
    const future = makeNode({ id: "future-anchor", title: "Future appointment", planned_start: "2026-10-21", scheduled_date: "2026-10-19", appointment_start_minute: 840 });
    const legacy = makeNode({ id: "legacy", title: "Legacy scheduled action", planned_start: "2026-10-21", scheduled_date: "2026-10-19" });
    const master = snapshot([today, future, legacy]);
    master.goals = [{ id: "g", parent_id: null, title: "Current plan", description: "", success_criteria: "", planned_start: null, planned_end: null, hard_deadline: null, priority: "normal", status: "active" }];
    master.projects[0].goal_id = "g";
    vi.mocked(planService.read).mockResolvedValue(master);
    vi.mocked(planService.listPackages).mockResolvedValue({ exchange_directory: null, packages: [], snapshot_stale: false });
    render(<MemoryRouter><PlanningPage /></MemoryRouter>);
    await screen.findByText("Today appointment");
    const section = screen.getByRole("heading", { name: "今日完成情况" }).closest("section")!;
    expect(section).toHaveTextContent("Today appointment");
    expect(section).not.toHaveTextContent("Future appointment");
    expect(section).toHaveTextContent("Legacy scheduled action");
    for (const check of within(section).getAllByRole("checkbox")) expect(check).toBeDisabled();
    const upcoming = screen.getByRole("heading", { name: "未来 7 天完成情况" }).closest("section")!;
    expect(upcoming).toHaveTextContent("Future appointment");
    expect(master.nodes.map(node => node.scheduled_date)).toEqual(["2026-10-22", "2026-10-19", "2026-10-19"]);
    expect(planService.apply).not.toHaveBeenCalled();
  });
  it("localizes dynamically returned native anchor risks without translating the identifier", () => {
    localStorage.setItem("scheduleos.locale", "en");
    render(<I18nProvider><Diagnostic message="保留原文：改变固定开始时间。" /></I18nProvider>);
    expect(screen.getByRole("status")).toHaveTextContent("保留原文: Changes a fixed start time.");
  });
  it.each([
    ["固定开始时间必须为空或 0–1439 的整数分钟。", "A fixed start time must be null or an integer minute from 0 to 1439."],
    ["固定开始时间必须有计划开始日期。", "A fixed start time requires a planned start date."],
    ["固定开始时间只能用于单日行动；计划结束日期须留空或等于开始日期。", "A fixed start time is only valid for a single-day action; leave its end date empty or equal to its start date."],
    ["行动元数据损坏；已保留原数据，无法读取或修改固定开始时间。", "The action metadata is damaged. The original data was preserved; its fixed start time cannot be read or modified."],
    ["行动元数据类型无效；已保留原数据。", "The action metadata has an invalid type. The original data was preserved."]
  ])("localizes backend-owned anchor diagnostic: %s", (message, expected) => {
    localStorage.setItem("scheduleos.locale", "en");
    render(<I18nProvider><Diagnostic message={message} /></I18nProvider>);
    expect(screen.getByRole("status")).toHaveTextContent(expected);
  });
});
