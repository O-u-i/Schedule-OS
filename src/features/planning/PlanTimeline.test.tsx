import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { I18nProvider } from "../../shared/i18n";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PlanTimeline } from "./PlanTimeline";
import type { PlanNode, PlanSnapshot } from "./types";

const makeNode = (id: string, data: Partial<PlanNode> = {}): PlanNode => ({
  id, title: id, project_id: "p", tree_id: "tree", parent_id: null, description: "",
  status: "not_started", node_type: "task", planned_start: null, planned_end: null,
  deadline: null, estimate_minutes: null, scheduled_date: null, acceptance_criteria: "", include_in_progress: 0, ...data
});
const snapshot: PlanSnapshot = {
  master_id: "synthetic", revision: 1, exported_at: "2026-10-21", exchange_directory: null, snapshot_stale: false,
  goals: [], projects: [{ id: "p", name: "Synthetic project", description: "", goal_id: null, status: "active", archived_at: null, custom_color: "#34583f", current_progress: 0 }],
  nodes: [], commitments: [], budgets: [], constraints: [], evidence: []
};
const window = { start: "2026-10-21", end: "2026-10-27" };
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); localStorage.clear(); });

describe("single planning route", () => {
  it("groups real dates in chronological order and keeps undated work off the line", () => {
    const nodes = [makeNode("later", { planned_start: "2026-10-24" }), makeNode("early", { planned_start: "2026-10-22", appointment_start_minute: 540 }), makeNode("same-day", { scheduled_date: "2026-10-22" }), makeNode("unscheduled")];
    const { container } = render(<PlanTimeline snapshot={snapshot} nodes={nodes} window={window} onEdit={vi.fn()} />);
    expect(Array.from(container.querySelectorAll(".plan-route-stop time"), item => item.getAttribute("datetime"))).toEqual(["2026-10-21", "2026-10-22", "2026-10-24", "2026-10-27"]);
    const shared = container.querySelector('[data-date="2026-10-22"]')!;
    expect(within(shared as HTMLElement).getAllByRole("button")).toHaveLength(2);
    expect(within(shared as HTMLElement).getByText(/09:00/)).toHaveTextContent("结束时间待定");
    expect(container.querySelector(".plan-route-rows")).not.toHaveTextContent("unscheduled");
    expect(screen.getByText("unscheduled")).toBeInTheDocument();
    expect(container.querySelectorAll(".plan-timeline-track")).toHaveLength(0);
  });

  it("retains true range endpoints, end-only dates, deadlines and ongoing intervals", () => {
    const nodes = [
      makeNode("range", { planned_start: "2026-10-22", planned_end: "2026-10-25" }),
      makeNode("end-only", { planned_end: "2026-10-23" }),
      makeNode("ongoing", { planned_start: "2026-10-01", planned_end: "2026-11-01" }),
      makeNode("deadline", { planned_start: "2026-10-01", planned_end: "2026-10-10", deadline: "2026-10-26" }),
      makeNode("start-only", { planned_start: "2026-10-24" }),
      makeNode("outside", { scheduled_date: "2027-01-01" }),
      makeNode("group", { node_type: "container", planned_start: "2026-10-22" })
    ];
    const original = JSON.stringify(nodes);
    const { container } = render(<PlanTimeline snapshot={snapshot} nodes={nodes} window={window} onEdit={vi.fn()} />);
    expect(screen.getAllByRole("button", { name: /range/ })).toHaveLength(2);
    expect(screen.getByRole("button", { name: /end-only/ })).toHaveTextContent("开始日期待定 · 结束 2026-10-23");
    expect(screen.getByRole("button", { name: /ongoing/ })).toHaveTextContent("持续中ongoingSynthetic project开始 2026-10-01 · 结束 2026-11-01");
    expect(container.querySelector('[data-date="2026-10-21"]')).toHaveTextContent("ongoing");
    expect(container.querySelector('[data-date="2026-10-26"]')).toHaveTextContent("deadline");
    expect(screen.getByRole("button", { name: /start-only/ })).toHaveTextContent("结束时间待定");
    expect(screen.queryByText("outside")).not.toBeInTheDocument();
    expect(screen.queryByText("group")).not.toBeInTheDocument();
    expect(JSON.stringify(nodes)).toBe(original);
    expect(container.querySelectorAll('time[datetime="2026-11-01"]')).toHaveLength(0);
  });

  it("opens the existing node editor by keyboard without calling a data service", async () => {
    const node = makeNode("edit-me", { planned_start: "2026-10-22" });
    const onEdit = vi.fn();
    render(<PlanTimeline snapshot={snapshot} nodes={[node]} window={window} onEdit={onEdit} />);
    const button = screen.getByRole("button", { name: /edit-me/ });
    button.focus();
    await userEvent.keyboard("{Enter}");
    expect(onEdit).toHaveBeenCalledExactlyOnceWith({ kind: "node", value: node });
  });

  it("retains a clear empty viewing line without inventing actions", () => {
    const { container } = render(<PlanTimeline snapshot={snapshot} nodes={[]} window={window} onEdit={vi.fn()} />);
    expect(screen.getByText("这个窗口内还没有明确区间。")).toBeInTheDocument();
    expect(screen.getByText("观察起点")).toBeInTheDocument();
    expect(screen.getByText("观察终点")).toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
    expect(container.querySelectorAll(".plan-route-stop")).toHaveLength(2);
  });

  it("keeps English route labels pure while preserving authored text", () => {
    localStorage.setItem("scheduleos.locale", "en");
    const nodes = [makeNode("保留原文", { planned_start: "2026-10-22" }), makeNode("range", { planned_start: "2026-10-01", planned_end: "2026-10-23" }), makeNode("end", { planned_end: "2026-10-24" }), makeNode("deadline", { deadline: "2026-10-25" }), makeNode("scheduled", { scheduled_date: "2026-10-26" }), makeNode("undated")];
    const { container } = render(<I18nProvider><PlanTimeline snapshot={snapshot} nodes={nodes} window={window} onEdit={vi.fn()} /></I18nProvider>);
    expect(screen.getByText("保留原文")).toBeInTheDocument();
    expect(container.textContent?.replace("保留原文", "")).not.toMatch(/[\u3400-\u9fff]/);
    for (const element of container.querySelectorAll("[aria-label],[title]")) {
      expect(element.getAttribute("aria-label") ?? "").not.toMatch(/[\u3400-\u9fff]/);
      expect(element.getAttribute("title") ?? "").not.toMatch(/[\u3400-\u9fff]/);
    }
  });

  it("folds a single connected SVG route at the measured width and unfolds on resize", () => {
    let width = 520;
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
      if (this.classList.contains("plan-route-frame")) return { x: 0, y: 0, left: 0, top: 0, right: width, bottom: 600, width, height: 600, toJSON: () => ({}) };
      const stop = this.closest(".plan-route-stop")!;
      const all = Array.from(stop.parentElement!.parentElement!.querySelectorAll(".plan-route-stop"));
      const index = all.indexOf(stop);
      const count = Math.max(1, Math.floor((width - 32) / 228));
      const row = Math.floor(index / count), position = index % count;
      const left = 40 + (row % 2 ? count - 1 - position : position) * 228, top = row * 200 + 9;
      return { x: left, y: top, left, top, right: left + 12, bottom: top + 12, width: 12, height: 12, toJSON: () => ({}) };
    });
    const nodes = Array.from({ length: 5 }, (_, index) => makeNode("n" + index, { planned_start: "2026-10-" + (21 + index) }));
    const { container } = render(<PlanTimeline snapshot={snapshot} nodes={nodes} window={window} onEdit={vi.fn()} />);
    expect(container.querySelectorAll(".plan-route-row")).toHaveLength(3);
    expect(container.querySelector(".plan-route-row.is-return")).not.toBeNull();
    const path = container.querySelector(".plan-route-line path")!;
    expect(path.getAttribute("d")).toMatch(/^M .* Q /);
    expect(path.getAttribute("d")?.match(/M /g)).toHaveLength(1);
    width = 1600;
    fireEvent(globalThis.window, new Event("resize"));
    expect(container.querySelectorAll(".plan-route-row")).toHaveLength(1);
    expect(path.getAttribute("d")).not.toContain(" Q ");
    expect(Array.from(container.querySelectorAll(".plan-route-stop time"), item => item.getAttribute("datetime"))).toEqual(["2026-10-21", "2026-10-22", "2026-10-23", "2026-10-24", "2026-10-25", "2026-10-27"]);
  });
});
