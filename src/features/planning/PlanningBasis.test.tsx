import { render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PlanningPage } from "./PlanningPage";
import { planService } from "./planService";
import type { PlanSnapshot } from "./types";

vi.mock("./planService", () => ({ planService: { read: vi.fn(), listPackages: vi.fn() } }));
vi.mock("../../infrastructure/events/dataChangeBus", () => ({ subscribeDataChanged: vi.fn(async () => vi.fn()) }));
const initial = {
  master_id: "synthetic-basis", revision: 1, exported_at: "2026-10-21", exchange_directory: null, snapshot_stale: false,
  goals: [{ id: "g", parent_id: null, title: "Synthetic goal", description: "next goal step", success_criteria: "每两周复核三门课程进度。", status: "draft" }],
  projects: [{ id: "p", name: "Synthetic project", goal_id: "g", status: "active", archived_at: null, description: "next project step", current_progress: 0 }],
  nodes: [{ id: "n", title: "Synthetic action", project_id: "p", parent_id: null, node_type: "task", status: "not_started", description: "next action step", acceptance_criteria: "先完成依赖 A，再开始 B；每次投入 30 分钟。", estimate_minutes: 60 }],
  commitments: [], budgets: [], constraints: [], evidence: []
} as unknown as PlanSnapshot;

describe("authored planning basis", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(planService.read).mockResolvedValue(structuredClone(initial));
    vi.mocked(planService.listPackages).mockResolvedValue({ exchange_directory: null, packages: [], snapshot_stale: false });
  });
  it("shows saved goal and action basis before generated summaries", async () => {
    render(<MemoryRouter><PlanningPage view="outline" /></MemoryRouter>);
    await waitFor(() => expect(document.querySelector(".plan-goal .plan-outline-basis")).toHaveTextContent("每两周复核三门课程进度。"));
    expect(screen.getByText("先完成依赖 A，再开始 B；每次投入 30 分钟。")).toBeInTheDocument();
    expect(screen.queryByText(/预计投入 1 小时，按剩余时间安排/)).not.toBeInTheDocument();
  });
  it("falls back to derived facts only when the authored basis is empty or boilerplate", async () => {
    const data = structuredClone(initial);
    data.goals[0].success_criteria = "AI生成、待本人审核的初次导入候选；不是已采用或已完成。";
    data.nodes[0].acceptance_criteria = "";
    vi.mocked(planService.read).mockResolvedValue(data);
    render(<MemoryRouter><PlanningPage view="outline" /></MemoryRouter>);
    await waitFor(() => expect(document.querySelector(".plan-goal .plan-outline-basis")).toHaveTextContent("1 个项目，1 项未完成行动"));
    expect(document.querySelector(".planning-page")?.textContent).not.toMatch(/预计投入|未估时|小时/);
  });
});
