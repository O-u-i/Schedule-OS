import { fireEvent, render, screen } from "@testing-library/react";
import { I18nProvider } from "../../shared/i18n";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PlanTimeline } from "./PlanTimeline";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import type { ReferenceStatus } from "./ReferenceStatusControl";
import type { PlanNode } from "./types";

const makeNode = (id: string, data: Partial<PlanNode> = {}): PlanNode => ({
  id, title: id, project_id: "p", tree_id: "tree", parent_id: null, description: "",
  status: "not_started", node_type: "task", planned_start: null, planned_end: null,
  deadline: null, estimate_minutes: null, scheduled_date: null, acceptance_criteria: "", include_in_progress: 0, ...data
});
const window = { start: "2026-10-21", end: "2026-10-27" };
beforeEach(() => {
  vi.setSystemTime(new Date("2026-10-21T00:00:00Z"));
});
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); localStorage.clear(); });

describe("single planning route", () => {
  it("resolves one consistent path per visible action, even with duplicate entries on the same date", () => {
    const first = makeNode("a", { reference_date: window.start, planned_start: window.start });
    const nodes = [
      { ...first, title: "later duplicate", planned_start: window.end },
      makeNode("b", { reference_date: window.start }),
      first,
      makeNode("outside", { planned_start: "2030-12-01" }),
      makeNode("group", { node_type: "container", planned_start: window.start })
    ];
    const pathFor = vi.fn((node: PlanNode) => "Group / " + node.title);
    const { container } = render(<PlanTimeline nodes={nodes} window={window} pathFor={pathFor} />);
    const hints = [...container.querySelectorAll(".plan-path-hint")];
    expect(hints.map(hint => hint.getAttribute("data-path"))).toEqual(["Group / a", "Group / b"]);
    for (const hint of hints) {
      expect(hint.getAttribute("aria-label")).toBe(hint.getAttribute("title"));
      expect(hint.getAttribute("title")).toBe(hint.getAttribute("data-path"));
    }
    expect(pathFor).toHaveBeenCalledTimes(2);
  });

  it("keeps elapsed actions on their original timeline dates and editable", async () => {
    vi.setSystemTime(new Date("2026-10-24T04:00:00Z"));
    const nodes = [
      makeNode("Synthetic past action", { planned_start: "2026-10-22", status: "completed" }),
      makeNode("Synthetic past deadline", { deadline: "2026-10-21" }),
      makeNode("Synthetic outside range", { planned_start: "2026-10-20" })
    ];
    const original = structuredClone(nodes);
    const changeDate = vi.fn(async () => undefined);
    const user = userEvent.setup();
    render(<PlanTimeline nodes={nodes} window={window} statusFor={node => node.status === "completed" ? "completed" : "unseen"} onDateChange={changeDate} />);
    const card = screen.getByRole("button", { name: "Synthetic past action" });
    expect(card).toBeVisible();
    expect(card.closest("[data-date]")).toHaveAttribute("data-date", "2026-10-22");
    expect(screen.getByText("Synthetic past deadline")).toBeVisible();
    expect(screen.queryByText("Synthetic outside range")).not.toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "时间线归档" })).not.toBeInTheDocument();
    await user.dblClick(card);
    expect(screen.getByLabelText("参考日期")).toHaveValue("2026-10-22");
    expect(screen.getByRole("combobox")).toHaveTextContent("已完成");
    expect(changeDate).not.toHaveBeenCalled();
    expect(nodes).toEqual(original);
  });

  it("shows the action without legacy date prefixes or deadline disclaimers", () => {
    const title = "10/22｜09:30 制作纸模｜不是学校截止";
    const node = makeNode("demo-action", { planned_start: "2026-10-22", title });
    render(<PlanTimeline nodes={[node]} window={window} />);
    expect(screen.getByText("制作纸模", { selector: "strong" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: title })).toBeInTheDocument();
  });
  it("moves only onto a timeline date zone and leaves off-grid or cancelled drags unchanged", async () => {
    vi.stubGlobal("PointerEvent", MouseEvent);
    const move = vi.fn(async () => undefined);
    const { container } = render(<PlanTimeline nodes={[makeNode("Move me", { planned_start: "2026-10-22" })]} window={window} onDateChange={move} />);
    const card = screen.getByRole("button", { name: "Move me" });
    let target: Element = document.body;
    Object.defineProperty(document, "elementFromPoint", { configurable: true, value: () => target });
    const drag = (cancel = false) => {
      fireEvent.pointerDown(card, { button: 0, pointerId: 7, clientX: 10, clientY: 10 });
      fireEvent.pointerMove(globalThis.window, { pointerId: 7, clientX: 100, clientY: 100 });
      fireEvent[cancel ? "pointerCancel" : "pointerUp"](globalThis.window, { pointerId: 7, clientX: 100, clientY: 100 });
    };
    drag();
    expect(move).not.toHaveBeenCalled();
    target = container.querySelector('[data-date="2026-10-27"] time')!;
    drag(true);
    expect(move).not.toHaveBeenCalled();
    drag();
    expect(move).toHaveBeenCalledWith(expect.objectContaining({ id: "Move me" }), "2026-10-27");
  });
  it("opens only review state and date on doubleclick and moves the single card", async () => {
    const user = userEvent.setup();
    function Timeline() {
      const [node, setNode] = useState(makeNode("Read evidence", { planned_start: "2026-10-22", deadline: "2026-12-01" }));
      const [status, setStatus] = useState<ReferenceStatus>("unseen");
      return <PlanTimeline nodes={[node]} window={window} pathFor={() => "Direction / Project / Group / Read evidence"} statusFor={() => status} onStatusChange={(_, next) => setStatus(next)} onDateChange={async (_, date) => setNode({ ...node, reference_date: date })} />;
    }
    const { container } = render(<Timeline />);
    const card = container.querySelector(".plan-timeline-reference-card")!;
    await user.click(card);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    await user.dblClick(card);
    const dialog = screen.getByRole("dialog");
    expect(dialog.querySelectorAll("input")).toHaveLength(1);
    await user.click(screen.getByRole("combobox", { name: "Read evidence审查状态" }));
    expect(screen.getByRole("listbox").style.position).toBe("fixed");
    await user.keyboard("{Escape}");
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
    await user.click(screen.getByRole("combobox", { name: "Read evidence审查状态" }));
    await user.click(screen.getByRole("option", { name: "已完成" }));
    expect(card).toHaveAttribute("data-review-state", "completed");
    fireEvent.change(screen.getByLabelText("参考日期"), { target: { value: "2026-10-26" } });
    expect(await screen.findByText("Read evidence")).toBeInTheDocument();
    expect(container.querySelector('[data-date="2026-10-26"]')).toHaveTextContent("Read evidence");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getAllByText("Read evidence")).toHaveLength(1);
  });
  it("places each action only once and never creates an undated backlog", () => {
    const node = makeNode("One action", { planned_start: "2026-10-22", planned_end: "2026-10-24", deadline: "2026-10-26" });
    render(<PlanTimeline nodes={[node, makeNode("No date")]} window={window} />);
    expect(screen.getAllByText("One action")).toHaveLength(1);
    expect(screen.queryByRole("region", { name: "待排期行动" })).not.toBeInTheDocument();
  });
  it("shows only action titles on cards and keeps dates only on the route", () => {
    const node = makeNode("title only", {
      planned_start: "2026-10-22",
      planned_end: "2026-10-24",
      description: "Detail that belongs outside the reference card"
    });
    const { container } = render(<PlanTimeline nodes={[node]} window={window} />);
    const card = container.querySelector(".plan-timeline-reference-card")!;
    expect(card.querySelector("strong")?.textContent).toBe("title only");
    expect(container.querySelectorAll(".plan-route-stop time")).toHaveLength(3);
    expect(card.textContent).not.toContain("2026-10-22");
    expect(card.textContent).not.toContain("Synthetic project");
    expect(card.textContent).not.toContain("Detail that belongs outside the reference card");
  });

  it("groups real dates in chronological order and keeps undated work off the line", () => {
    const nodes = [makeNode("later", { planned_start: "2026-10-24" }), makeNode("early", { planned_start: "2026-10-22", appointment_start_minute: 540 }), makeNode("same-day", { scheduled_date: "2026-10-22" }), makeNode("unscheduled")];
    const { container } = render(<PlanTimeline nodes={nodes} window={window} />);
    expect(Array.from(container.querySelectorAll(".plan-route-stop time"), item => item.getAttribute("datetime"))).toEqual(["2026-10-21", "2026-10-22", "2026-10-24", "2026-10-27"]);
    const shared = container.querySelector('[data-date="2026-10-22"]')!;
    expect(shared.querySelectorAll(".plan-timeline-reference-card")).toHaveLength(2);
    expect(shared.querySelector(".plan-timeline-reference-card")).toHaveTextContent("early");
    expect(container.querySelector(".plan-route-rows")).not.toHaveTextContent("unscheduled");
    expect(screen.queryByText("unscheduled")).not.toBeInTheDocument();
    expect(container.querySelectorAll(".plan-timeline-track")).toHaveLength(0);
  });

  it("uses one reference anchor without cloning endpoints or changing source dates", () => {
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
    const { container } = render(<PlanTimeline nodes={nodes} window={window} />);
    expect(screen.getAllByText("range")).toHaveLength(1);
    expect(screen.getByText("end-only").closest(".plan-timeline-reference-card")).toHaveTextContent("end-only");
    expect(screen.queryByText("ongoing")).not.toBeInTheDocument();
    expect(screen.queryByText("deadline")).not.toBeInTheDocument();
    expect(screen.getByText("start-only").closest(".plan-timeline-reference-card")?.querySelector("strong")?.textContent).toBe("start-only");
    expect(screen.queryByText("outside")).not.toBeInTheDocument();
    expect(screen.queryByText("group")).not.toBeInTheDocument();
    expect(JSON.stringify(nodes)).toBe(original);
    expect(container.querySelectorAll('time[datetime="2026-11-01"]')).toHaveLength(0);
  });

  it("retains a clear empty viewing line without inventing actions", () => {
    const { container } = render(<PlanTimeline nodes={[]} window={window} />);
    expect(screen.getByText("这个窗口内还没有明确区间。")).toBeInTheDocument();
    expect(screen.getByText("观察起点")).toBeInTheDocument();
    expect(screen.getByText("观察终点")).toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
    expect(container.querySelectorAll(".plan-route-stop")).toHaveLength(2);
  });

  it("keeps English route labels pure while preserving authored text", () => {
    localStorage.setItem("scheduleos.locale", "en");
    const nodes = [makeNode("保留原文", { planned_start: "2026-10-22" }), makeNode("range", { planned_start: "2026-10-01", planned_end: "2026-10-23" }), makeNode("end", { planned_end: "2026-10-24" }), makeNode("deadline", { deadline: "2026-10-25" }), makeNode("scheduled", { scheduled_date: "2026-10-26" }), makeNode("undated")];
    const { container } = render(<I18nProvider><PlanTimeline nodes={nodes} window={window} /></I18nProvider>);
    expect(screen.getByText("保留原文")).toBeInTheDocument();
    expect(container.textContent?.replace("保留原文", "")).not.toMatch(/[\u3400-\u9fff]/);
    for (const element of container.querySelectorAll("[aria-label],[title]")) {
      expect(element.getAttribute("aria-label")?.replace("保留原文", "") ?? "").not.toMatch(/[\u3400-\u9fff]/);
      expect(element.getAttribute("title")?.replace("保留原文", "") ?? "").not.toMatch(/[\u3400-\u9fff]/);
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
    const { container } = render(<PlanTimeline nodes={nodes} window={window} />);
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
