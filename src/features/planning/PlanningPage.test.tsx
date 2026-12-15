import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PlanningPage } from "./PlanningPage";
import { PlanDataSettings } from "./PlanDataSettings";
import { planService } from "./planService";
import { folderService } from "../worktree/folderService";
import type { PlanNode, PlanSnapshot } from "./types";
import { I18nProvider } from "../../shared/i18n";
import { todayKey } from "../../shared/dates";

const folderCatalogMock = vi.hoisted(() => ({ value: { folders: [] as { id: string; name: string }[], projectFolderIds: {} as Record<string, string> } }));
const workTreeMock = vi.hoisted(() => ({ load: vi.fn(), updateNode: vi.fn() }));
vi.mock("./planService", () => ({ planService: { read: vi.fn(), version: vi.fn(), listPackages: vi.fn(), previewFile: vi.fn(), previewManual: vi.fn(), apply: vi.fn(), configureExchange: vi.fn(), exportSnapshot: vi.fn() } }));
vi.mock("../../infrastructure/events/dataChangeBus", () => ({ subscribeDataChanged: vi.fn(async () => vi.fn()) }));
vi.mock("../worktree/folderService", () => ({ folderService: { getCatalog: vi.fn(async () => folderCatalogMock.value), load: vi.fn(async () => ({})) } }));
vi.mock("../worktree/workTreeService", () => ({ workTreeService: workTreeMock }));
const initial: PlanSnapshot = { master_id: "synthetic-master", revision: 4, exported_at: "2026-10-19", exchange_directory: "C:/synthetic-exchange", snapshot_stale: false, goals: [], projects: [], nodes: [], commitments: [], budgets: [], constraints: [], evidence: [] };
const preview = { preview_token: "bound-token", package_id: "package", summary: "合成验收目标", base_revision: 4, current_revision: 4, already_applied: false, changes: [{ entity: "goal" as const, action: "upsert", id: "g", label: "合成验收目标" }], risks: ["改变目标需要确认"], requires_confirmation: true };
const setup = (view?: "focus" | "outline" | "timeline" | "weekly") => render(<MemoryRouter><PlanningPage view={view} /></MemoryRouter>);
const setupDataSettings = () => render(<PlanDataSettings />);

afterEach(() => { delete (window as Window & { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__; vi.useRealTimers(); });

describe("planning workbench user paths", () => {
  it("keeps the full path and scoped warnings when timeline search hides ancestors", async () => {
    vi.mocked(planService.read).mockResolvedValue({
      ...initial,
      goals: [{ id: "g", title: "Direction" }, { id: "child", parent_id: "g", title: "Stage" }] as PlanSnapshot["goals"],
      projects: [{ id: "p", name: "Project", goal_id: "child" }] as PlanSnapshot["projects"],
      nodes: [
        { id: "group", project_id: "p", title: "Group", node_type: "container" },
        { id: "n", project_id: "p", parent_id: "group", title: "Action", node_type: "task", reference_date: "2030-01-10" },
        { id: "other", project_id: "p", title: "Other", node_type: "task", metadata_warning: "invalid", reference_date: "2030-01-11" }
      ] as PlanNode[]
    });
    render(<MemoryRouter><PlanningPage view="timeline" liveMaster /></MemoryRouter>);
    fireEvent.change(await screen.findByPlaceholderText("搜索行动与说明"), { target: { value: "action" } });
    expect(screen.getByTitle("Direction / Stage / Project / Group / Action")).toBeInTheDocument();
    expect(screen.queryByText("Other")).toBeNull();
    expect(screen.getByText("行动元数据需要核对")).toBeVisible();
    expect(planService.read).toHaveBeenCalledOnce();
  });

  it("lets a failed folder catalog retry without reloading or discarding the master", async () => {
    vi.mocked(folderService.getCatalog).mockRejectedValueOnce(new Error("无法加载项目文件夹。"));
    const user = userEvent.setup();
    render(<MemoryRouter><PlanningPage view="timeline" liveMaster /></MemoryRouter>);
    await screen.findByRole("combobox", { name: "计划范围" });
    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent("无法加载项目文件夹。");
    await user.click(within(alert).getByRole("button", { name: "重试读取" }));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(folderService.getCatalog).toHaveBeenCalledTimes(2);
    expect(planService.read).toHaveBeenCalledOnce();
  });

  it("loads just the folder catalog for master timeline scope, and no folder data for weekly reference", async () => {
    folderCatalogMock.value.folders = Array.from({ length: 12 }, (_, i) => ({ id: String(i), name: `Folder ${i}` }));
    const user = userEvent.setup();
    const timeline = render(<MemoryRouter><PlanningPage view="timeline" liveMaster /></MemoryRouter>);
    await user.click(await screen.findByRole("combobox", { name: "计划范围" }));
    expect(screen.getByRole("option", { name: "Folder 11" })).toBeVisible();
    expect(folderService.getCatalog).toHaveBeenCalledTimes(1);
    expect.soft(folderService.load).not.toHaveBeenCalled();
    timeline.unmount();
    vi.clearAllMocks();

    setup("weekly");
    await screen.findByRole("heading", { name: "每周作息参考" });
    expect(planService.read).toHaveBeenCalledTimes(1);
    expect.soft(folderService.getCatalog).not.toHaveBeenCalled();
    expect(folderService.load).not.toHaveBeenCalled();
  });

  it("reflows the live master timeline without resetting a typed date or applying over an external edit", async () => {
    vi.useFakeTimers();
    Object.defineProperty(window, "__TAURI_INTERNALS__", { configurable: true, value: {} });
    const visibility = vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
    const node = { id: "n", project_id: "p", title: "Synthetic live milestone", reference_date: "2030-01-10", node_type: "milestone", status: "not_started" } as PlanNode;
    const previous = { ...initial, projects: [{ id: "p", name: "No goal needed" } as PlanSnapshot["projects"][number]], nodes: [node] };
    const next = { ...previous, revision: 5, nodes: [{ ...node, reference_date: "2030-01-11" }] };
    vi.mocked(planService.read).mockResolvedValueOnce(previous).mockResolvedValue(next);
    vi.mocked(planService.version).mockResolvedValue(next);
    const mounted = render(<MemoryRouter><PlanningPage view="timeline" liveMaster /></MemoryRouter>);
    try {
      await act(async () => {});
      const card = screen.getByRole("button", { name: node.title });
      fireEvent.doubleClick(card);
      const input = screen.getByLabelText("参考日期") as HTMLInputElement;
      input.value = "";
      await act(async () => vi.advanceTimersByTimeAsync(5000));
      expect(document.querySelector('[data-date="2030-01-11"]')).toHaveTextContent(node.title);
      expect(screen.getByRole("dialog")).toBeVisible();
      expect(input).toHaveValue("");
      fireEvent.change(input, { target: { value: "2030-01-15" } });
      await act(async () => {});
      expect(screen.getByRole("alert")).toHaveTextContent("行动已变更");
      expect(input).toHaveValue("2030-01-15");
      expect(planService.apply).not.toHaveBeenCalled();
    } finally {
      mounted.unmount();
      visibility.mockRestore();
      vi.useRealTimers();
    }
  });

  it("shows this weeks archived reference actions without executable checkboxes", async () => {
    vi.mocked(planService.read).mockResolvedValue({ ...structuredClone(initial), goals: [{ id: "g", title: "Direction", status: "draft" } as PlanSnapshot["goals"][number]], projects: [{ id: "p", name: "Project", goal_id: "g", archived_at: "2026-10-23" } as PlanSnapshot["projects"][number]], nodes: [{ id: "n", project_id: "p", parent_id: null, title: "Read-only weekly plan", description: "", node_type: "task", status: "not_started", reference_date: todayKey() } as PlanNode] });
    setup("focus");
    expect(await screen.findByText("Read-only weekly plan")).toBeVisible();
    expect(screen.queryByRole("checkbox", { name: "Read-only weekly plan" })).not.toBeInTheDocument();
    expect(planService.apply).not.toHaveBeenCalled();
    expect(workTreeMock.updateNode).not.toHaveBeenCalled();
  });
  it("collapses and reopens the outline hierarchy without hiding its action index", async () => {
    const user = userEvent.setup();
    localStorage.clear();
    vi.mocked(planService.read).mockResolvedValue({ ...structuredClone(initial), goals: [{ id: "g", title: "Direction", status: "draft" } as PlanSnapshot["goals"][number]], projects: [{ id: "p", name: "Project", goal_id: "g", archived_at: null } as PlanSnapshot["projects"][number]] });
    setup("outline");
    await user.click(await screen.findByRole("button", { name: "折叠全部" }));
    expect(document.querySelector(".plan-goal")).not.toHaveAttribute("open");
    expect(document.querySelector(".plan-outline-project")).not.toHaveAttribute("open");
    await user.click(screen.getByRole("button", { name: "展开全部" }));
    expect(document.querySelector(".plan-goal")).toHaveAttribute("open");
    expect(document.querySelector(".plan-outline-project")).toHaveAttribute("open");
  });
  it("opens and focuses the action when its folder entry is selected", async () => {
    localStorage.clear();
    const user = userEvent.setup();
    vi.mocked(planService.read).mockResolvedValue({ ...structuredClone(initial),
      goals: [{ id: "g", title: "Direction", status: "draft" } as PlanSnapshot["goals"][number]],
      projects: [{ id: "p", name: "Project", goal_id: "g", archived_at: null } as PlanSnapshot["projects"][number]],
      nodes: [{ id: "n", project_id: "p", tree_id: "tree", parent_id: null, title: "Find this step", description: "", node_type: "task", status: "not_started" } as PlanNode] });
    setup("outline");
    const folders = await screen.findByRole("complementary", { name: "计划文件夹" });
    await user.click(within(folders).getByRole("button", { name: "Find this step" }));
    const details = document.querySelector(".plan-action");
    expect(details).toHaveAttribute("open");
    expect(details?.querySelector("summary")).toHaveFocus();
  });
  it("opens the entire authored reference plan and filters a selected horizon without changing its dates", async () => {
    vi.setSystemTime(new Date("2030-01-10T03:00:00Z"));
    localStorage.clear();
    const user = userEvent.setup();
    const snapshot = structuredClone(initial);
    snapshot.goals = [{ id: "g", title: "Direction", status: "draft" } as PlanSnapshot["goals"][number]];
    snapshot.projects = [{ id: "p", name: "Project", goal_id: "g", archived_at: null } as PlanSnapshot["projects"][number]];
    snapshot.nodes = ["2030-01-03", "2030-01-10", "2030-03-11"].map((date, index) => ({ id: `n${index}`, project_id: "p", tree_id: "tree", parent_id: null, title: `Plan ${index}`, description: "", reference_date: date, node_type: "task", status: "not_started" } as PlanNode));
    vi.mocked(planService.read).mockResolvedValue(snapshot);
    setup("timeline");
    const past = await screen.findByRole("button", { name: "Plan 0" });
    expect(past).toBeVisible();
    expect(screen.getByRole("button", { name: "Plan 2" })).toBeVisible();
    await user.click(screen.getByRole("button", { name: "1 周" }));
    expect(screen.queryByRole("button", { name: "Plan 0" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Plan 1" })).toBeVisible();
    expect(screen.queryByRole("region", { name: "时间线归档" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Plan 2" })).not.toBeInTheDocument();
    expect(planService.apply).not.toHaveBeenCalled();
  });
  it("saves a timeline reference date with no actual or deadline edits", async () => {
    vi.setSystemTime(new Date("2026-10-27T03:00:00Z"));
    localStorage.clear();
    const user = userEvent.setup();
    const snapshot = structuredClone(initial);
    snapshot.goals = [{ id: "g", title: "Direction", status: "draft" } as PlanSnapshot["goals"][number]];
    snapshot.projects = [{ id: "p", name: "Project", goal_id: "g", archived_at: "2026-10-23" } as PlanSnapshot["projects"][number]];
    snapshot.nodes = [{ id: "n", project_id: "p", tree_id: "tree", parent_id: null, title: "Move reference", description: "", planned_start: "2026-10-27", deadline: "2027-01-01", node_type: "task", status: "not_started" } as PlanNode];
    vi.mocked(planService.read).mockResolvedValue(snapshot);
    const safe = { ...preview, risks: [], requires_confirmation: false };
    vi.mocked(planService.previewManual).mockResolvedValue(safe);
    vi.mocked(planService.apply).mockImplementation(async () => { snapshot.nodes[0].reference_date = "2026-10-28"; return { package_id: "package", already_applied: false, revision: 5, snapshot_stale: false, export_error: null }; });
    setup("timeline");
    const card = await screen.findByRole("button", { name: "Move reference" });
    await user.dblClick(card);
    fireEvent.change(screen.getByLabelText("参考日期"), { target: { value: "2026-10-28" } });
    await waitFor(() => expect(planService.apply).toHaveBeenCalledWith(safe, false));
    expect(planService.previewManual).toHaveBeenCalledWith(snapshot, expect.any(String), [{ entity: "node", action: "upsert", id: "n", data: { reference_date: "2026-10-28" } }]);
    expect(snapshot.nodes[0].status).toBe("not_started");
    expect(snapshot.nodes[0].deadline).toBe("2027-01-01");
    expect(document.querySelector('[data-date="2026-10-28"]')).toHaveTextContent("Move reference");
  });
  it("shows retained reference plans expanded by default without restoring archived execution", async () => {
    localStorage.clear();
    const snapshot = structuredClone(initial);
    snapshot.goals = [{ id: "g", title: "Reference direction", status: "draft" } as PlanSnapshot["goals"][number]];
    snapshot.projects = [{ id: "p", name: "Reference project", goal_id: "g", archived_at: "2026-10-23" } as PlanSnapshot["projects"][number]];
    snapshot.nodes = [{ id: "n", project_id: "p", tree_id: "tree", parent_id: null, title: "Visible next step", description: "", planned_start: todayKey(), node_type: "task", status: "not_started" } as PlanNode];
    vi.mocked(planService.read).mockResolvedValue(snapshot);
    setup("outline");
    await screen.findByRole("combobox", { name: "Reference direction审查状态" });
    const action = await within(document.querySelector(".plan-outline") as HTMLElement).findByText("Visible next step");
    expect(action).toBeVisible();
    expect(document.querySelector(".plan-goal")).toHaveAttribute("open");
    expect(snapshot.projects[0].archived_at).toBe("2026-10-23");
    expect(planService.apply).not.toHaveBeenCalled();
  });
  it.each(["outline", "timeline"] as const)("shows archived plans as references in %s without restoring execution data", async (view) => {
    localStorage.clear();
    const user = userEvent.setup();
    const snapshot = structuredClone(initial);
    snapshot.goals = [{ id: "g", title: "Retained direction", status: "draft" } as PlanSnapshot["goals"][number]];
    snapshot.projects = [{ id: "p", name: "Archived reference", goal_id: "g", archived_at: "2026-10-20T12:00:00Z" } as PlanSnapshot["projects"][number]];
    snapshot.nodes = [{ id: "n", project_id: "p", tree_id: "t", parent_id: null, title: "Retained action", description: "", node_type: "task", status: "not_started", planned_start: todayKey(), planned_end: todayKey(), deadline: null, scheduled_date: null } as PlanNode];
    snapshot.projects.push({ id: "legacy", name: "Unlinked archive", goal_id: null, archived_at: "2026-10-20T12:00:00Z" } as PlanSnapshot["projects"][number]);
    snapshot.nodes.push({ ...snapshot.nodes[0], id: "legacy-node", project_id: "legacy", title: "Unrelated old action" });
    vi.mocked(planService.read).mockResolvedValue(snapshot);
    try {
      const page = setup(view);
      const toggle = await screen.findByRole("checkbox", { name: "显示归档参考" });
      expect(toggle).toBeChecked();
      expect(screen.getByText("1 项参考行动")).toBeVisible();
      await user.click(toggle);
      expect(screen.queryByText("Retained action")).not.toBeInTheDocument();
      await user.click(toggle);
      expect(screen.getAllByText("Retained action").length).toBeGreaterThan(0);
      expect(screen.queryByText("Unrelated old action")).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "归档项目 Archived reference" })).not.toBeInTheDocument();
      if (view === "outline") {
        expect(within(screen.getByRole("complementary", { name: "计划文件夹" })).getByRole("button", { name: "新建文件夹" })).toBeDisabled();
        expect(within(screen.getByRole("complementary", { name: "计划文件夹" })).getByRole("button", { name: "新建笔记" })).toBeDisabled();
        expect(screen.getByText("已归档参考")).toBeInTheDocument();
      }
      page.unmount();
      const reopened = setup(view);
      expect(await screen.findByRole("checkbox", { name: "显示归档参考" })).toBeChecked();
      expect(screen.getAllByText("Retained action").length).toBeGreaterThan(0);
      reopened.unmount();
      setup("focus");
      await screen.findByRole("heading", { name: "今日完成情况" });
      expect(screen.queryByRole("checkbox", { name: "Retained action" })).not.toBeInTheDocument();
      expect(snapshot.projects[0].archived_at).toBe("2026-10-20T12:00:00Z");
      expect(planService.apply).not.toHaveBeenCalled();
      expect(planService.previewManual).not.toHaveBeenCalled();
      expect(workTreeMock.updateNode).not.toHaveBeenCalled();
    } finally { localStorage.clear(); }
  });
  it("shows the weekly reference title only once at page level", async () => {
    vi.mocked(planService.read).mockResolvedValue(structuredClone(initial));
    setup("weekly");
    expect(await screen.findByRole("heading", { level: 1, name: "每周作息参考" })).toBeInTheDocument();
    expect(screen.getAllByRole("heading", { name: "每周作息参考" })).toHaveLength(1);
    expect(screen.getByRole("region", { name: "每周作息参考" })).toBeInTheDocument();
  });
  it("uses the full content width for the check-only focus view", async () => {
    vi.mocked(planService.read).mockResolvedValue(structuredClone(initial));
    setup("focus");
    await screen.findByRole("heading", { level: 1, name: "今日 / 本周" });
    expect(document.querySelector(".plan-content-grid")).toHaveClass("plan-content-grid--wide");
    expect(screen.getByRole("heading", { name: "今日完成情况" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "未来 7 天完成情况" })).toBeInTheDocument();
  });
  it("keeps Spring Check read-only in a browser without calling desktop write services", async () => {
    const user = userEvent.setup();
    vi.mocked(planService.read).mockResolvedValue({ ...structuredClone(initial),
      goals: [{ id: "g", parent_id: null, title: "Current plan", description: "", success_criteria: "", planned_start: null, planned_end: null, hard_deadline: null, priority: "normal", status: "active" }],
      projects: [{ id: "p", name: "Daily routine", goal_id: "g", archived_at: null } as PlanSnapshot["projects"][number]],
      nodes: [{ id: "n", project_id: "p", tree_id: "t", parent_id: null, title: "Morning run", node_type: "task", planned_start: todayKey(), planned_end: todayKey(), description: "", status: "not_started" } as PlanNode]
    });
    setup("focus");
    const check = await screen.findByRole("checkbox", { name: "Morning run" });
    expect(check).toBeDisabled();
    await user.click(check);
    expect(workTreeMock.load).not.toHaveBeenCalled();
    expect(workTreeMock.updateNode).not.toHaveBeenCalled();
  });
  it("keeps unlinked legacy projects out of Today / This week", async () => {
    const snapshot = structuredClone(initial);
    snapshot.goals = [{ id: "current-goal", parent_id: null, title: "Current plan", description: "", success_criteria: "", planned_start: null, planned_end: null, hard_deadline: null, priority: "normal", status: "active" }];
    snapshot.projects = [
      { id: "current-project", name: "Current project", goal_id: "current-goal", description: "", status: "active", archived_at: null, custom_color: "#34583f", current_progress: 0 },
      { id: "legacy-project", name: "Legacy project", goal_id: null, description: "", status: "active", archived_at: null, custom_color: "#34583f", current_progress: 0 }
    ];
    snapshot.nodes = [
      { id: "current-node", project_id: "current-project", tree_id: "current-tree", parent_id: null, title: "Current action", description: "", acceptance_criteria: "", node_type: "task", status: "not_started", planned_start: todayKey(), planned_end: todayKey(), deadline: null, estimate_minutes: null, scheduled_date: null, include_in_progress: 0 },
      { id: "legacy-node", project_id: "legacy-project", tree_id: "legacy-tree", parent_id: null, title: "Old action", description: "", acceptance_criteria: "", node_type: "task", status: "not_started", planned_start: todayKey(), planned_end: todayKey(), deadline: null, estimate_minutes: null, scheduled_date: null, include_in_progress: 0 }
    ];
    vi.mocked(planService.read).mockResolvedValue(snapshot);
    setup("focus");
    expect(await screen.findByRole("checkbox", { name: "Current action" })).toBeInTheDocument();
    expect(screen.queryByRole("checkbox", { name: "Old action" })).not.toBeInTheDocument();
  });
  it("starts each outline goal expanded while leaving its own reference status available", async () => {
    localStorage.clear();
    vi.mocked(planService.read).mockResolvedValue({ ...structuredClone(initial), goals: [{ id: "g-compact", parent_id: null, title: "Compact goal", description: "Next step", success_criteria: "Basis", planned_start: null, planned_end: null, hard_deadline: null, priority: "normal", status: "draft" }] });
    setup("outline");
    const status = await screen.findByRole("combobox", { name: "Compact goal审查状态" });
    expect(status).toHaveTextContent("未审查");
    expect(document.querySelector(".plan-goal")).toHaveAttribute("open");
  });
  it("gives every outline item exactly three independent GlideSelect review states", async () => {
    const user = userEvent.setup();
    localStorage.clear();
    const snapshot = structuredClone(initial);
    snapshot.goals = [{ id: "g-ref", parent_id: null, title: "Reference goal", description: "", success_criteria: "", planned_start: null, planned_end: null, hard_deadline: null, priority: "normal", status: "draft" }];
    snapshot.projects = [{ id: "p-ref", name: "Reference project", goal_id: "g-ref", description: "", status: "active", archived_at: null, custom_color: "#34583f", current_progress: 0 }];
    snapshot.nodes = [
      { id: "group-ref", project_id: "p-ref", tree_id: "t-ref", parent_id: null, title: "Reference group", description: "", acceptance_criteria: "", node_type: "container", status: "not_started", planned_start: null, planned_end: null, deadline: null, estimate_minutes: null, scheduled_date: null, include_in_progress: 0 },
      { id: "n-ref", project_id: "p-ref", tree_id: "t-ref", parent_id: "group-ref", title: "Reference action", description: "", acceptance_criteria: "", node_type: "task", status: "not_started", planned_start: todayKey(), planned_end: todayKey(), deadline: null, estimate_minutes: null, scheduled_date: null, include_in_progress: 0 }
    ];
    vi.mocked(planService.read).mockResolvedValue(snapshot);
    setup("outline");
    await screen.findByRole("combobox", { name: "Reference goal审查状态" });
    await within(document.querySelector(".plan-outline") as HTMLElement).findByText("Reference action");
    expect(screen.queryByText("未开始")).not.toBeInTheDocument();
    const states = ["未审查", "已审查", "已完成"];
    const labels = ["Reference goal", "Reference project", "Reference group", "Reference action"];
    for (const label of labels) {
      const select = screen.getByRole("combobox", { name: `${label}审查状态` });
      expect(select).toHaveTextContent("未审查");
      await user.click(select);
      const listbox = screen.getByRole("listbox", { name: `${label}审查状态` });
      expect(within(listbox).getAllByRole("option").map(option => option.querySelector(".glide-select__name")?.textContent)).toEqual(states);
      expect(select).toHaveAttribute("aria-expanded", "true");
      await user.keyboard("{Escape}");
      expect(screen.queryByRole("listbox", { name: `${label}审查状态` })).not.toBeInTheDocument();
    }
    const projectStatus = screen.getByRole("combobox", { name: "Reference project审查状态" });
    const groupStatus = screen.getByRole("combobox", { name: "Reference group审查状态" });
    const groupDetails = document.querySelector(".plan-node-group");
    expect(groupDetails).toHaveAttribute("open");
    await user.click(groupStatus);
    await user.click(screen.getByRole("option", { name: "已审查" }));
    expect(groupStatus).toHaveTextContent("已审查");
    expect(screen.getByRole("combobox", { name: "Reference action审查状态" })).toHaveTextContent("未审查");
    expect(groupDetails).toHaveAttribute("open");
    const projectDetails = document.querySelector(".plan-reference-item--project > .plan-outline-project");
    expect(projectDetails).toHaveAttribute("open");
    await user.click(projectStatus);
    await user.click(screen.getByRole("option", { name: "已审查" }));
    expect(projectStatus).toHaveTextContent("已审查");
    expect(projectDetails).toHaveAttribute("open");
    fireEvent.click(projectDetails?.querySelector("summary") as HTMLElement);
    expect(projectDetails).not.toHaveAttribute("open");
    fireEvent.click(projectDetails?.querySelector("summary") as HTMLElement);
    const actionStatus = screen.getByRole("combobox", { name: "Reference action审查状态" });
    const actionDetails = document.querySelector(".plan-reference-item--action > details.plan-action");
    expect(actionDetails).not.toHaveAttribute("open");
    await user.click(actionStatus);
    await user.click(screen.getByRole("option", { name: "已完成" }));
    expect(actionStatus).toHaveTextContent("已完成");
    expect(actionDetails).not.toHaveAttribute("open");
    expect(JSON.parse(localStorage.getItem("scheduleos.plan-reference-status.v1") ?? "{}")).toMatchObject({ "node:group-ref": "referenced", "project:p-ref": "referenced", "node:n-ref": "completed" });
  });
  it("keeps the timeline to action titles while preserving outline review status", async () => {
    localStorage.clear();
    localStorage.setItem("scheduleos.reference-status.v1", JSON.stringify({ "/": "referenced" }));
    const snapshot = structuredClone(initial);
    snapshot.goals = [{ id: "g-ref", parent_id: null, title: "Reference goal", description: "", success_criteria: "", planned_start: null, planned_end: null, hard_deadline: null, priority: "normal", status: "active" }];
    snapshot.projects = [{ id: "p-ref", name: "Reference project", goal_id: "g-ref", description: "", status: "active", archived_at: null, custom_color: "#34583f", current_progress: 0 }];
    snapshot.nodes = [{ id: "n-ref", project_id: "p-ref", tree_id: "t-ref", parent_id: null, title: "Shared reference action", description: "", acceptance_criteria: "", node_type: "task", status: "not_started", planned_start: todayKey(), planned_end: todayKey(), deadline: null, estimate_minutes: null, scheduled_date: null, include_in_progress: 0 }];
    vi.mocked(planService.read).mockResolvedValue(snapshot);
    const outline = setup("outline");
    const nodeStatus = await screen.findByRole("combobox", { name: "Shared reference action审查状态" });
    const user = userEvent.setup();
    await user.click(nodeStatus);
    await user.click(screen.getByRole("option", { name: "已审查" }));
    expect(JSON.parse(localStorage.getItem("scheduleos.plan-reference-status.v1") ?? "{}")["node:n-ref"]).toBe("referenced");
    expect(JSON.parse(localStorage.getItem("scheduleos.reference-status.v1") ?? "{}")["/"]).toBe("referenced");
    outline.unmount();

    const timeline = setup("timeline");
    expect(await screen.findByText("Shared reference action")).toBeInTheDocument();
    expect(screen.queryByRole("combobox", { name: "Shared reference action审查状态" })).not.toBeInTheDocument();
    timeline.unmount();

    setup("outline");
    expect(await screen.findByRole("combobox", { name: "Shared reference action审查状态" })).toHaveTextContent("已审查");
  });
  it("shows a selected nested goal and all its descendants without sibling projects", async () => {
    const user = userEvent.setup();
    const goal = (id: string, parent_id: string | null) => ({ id, parent_id, title: id, status: "draft" });
    vi.mocked(planService.read).mockResolvedValue({ ...structuredClone(initial),
      goals: [goal("root", null), goal("child", "root"), goal("grandchild", "child"), goal("sibling", "root")] as PlanSnapshot["goals"],
      projects: ["root", "child", "grandchild", "sibling"].map(id => ({ id: `p-${id}`, goal_id: id, name: `project-${id}`, status: "active", archived_at: null })) as PlanSnapshot["projects"] });
    setup("outline");
    await screen.findByRole("combobox", { name: "root审查状态" });
    await within(document.querySelector(".plan-outline") as HTMLElement).findByText("project-grandchild");
    await user.click(screen.getByRole("combobox", { name: "计划范围" }));
    await user.click(screen.getByRole("option", { name: "child" }));
    const outline = within(document.querySelector(".plan-outline") as HTMLElement);
    expect(outline.getByText("project-child")).toBeInTheDocument();
    expect(outline.getByText("project-grandchild")).toBeInTheDocument();
    expect(outline.queryByText("project-sibling")).not.toBeInTheDocument();
    expect(outline.queryByText("project-root")).not.toBeInTheDocument();
    expect(planService.apply).not.toHaveBeenCalled();
  });
  it("shows goals separately and assigns each project to one folder", async () => {
    folderCatalogMock.value = { folders: [{ id: "study", name: "学习" }, { id: "life", name: "生活" }], projectFolderIds: { "p-map-sample": "study", "p-car": "life" } };
    vi.mocked(planService.read).mockResolvedValue({ ...structuredClone(initial),
      goals: [{ id: "g", parent_id: null, title: "Main direction", description: "Next step", success_criteria: "Basis", planned_start: null, planned_end: null, hard_deadline: null, priority: "normal", status: "draft" }],
      projects: [
        { id: "p-map-sample", name: "制图试验", goal_id: "g", description: "", status: "active", archived_at: null },
        { id: "p-car", name: "种植试验", goal_id: "g", description: "", status: "active", archived_at: null }
      ] as PlanSnapshot["projects"]
    });
    setup("outline");
    expect(await screen.findByRole("combobox", { name: "Main direction审查状态" })).toHaveTextContent("未审查");
    const folders = Array.from(document.querySelectorAll(".plan-folder-group"));
    expect(folders).toHaveLength(2);
    expect(folders.map(folder => folder.textContent).join(" ")).toContain("制图试验");
    expect(folders.map(folder => folder.textContent).join(" ")).toContain("种植试验");
    expect(document.querySelectorAll(".plan-reference-item--project")).toHaveLength(2);
    expect(within(document.querySelector(".plan-outline") as HTMLElement).getByText("制图试验")).toBeInTheDocument();
    expect(within(document.querySelector(".plan-outline") as HTMLElement).getByText("种植试验")).toBeInTheDocument();
  });
  it("does not infer file folders from project names", async () => {
    vi.mocked(planService.read).mockResolvedValue({ ...structuredClone(initial),
      goals: [{ id: "g", parent_id: null, title: "Current plan", description: "", success_criteria: "", planned_start: null, planned_end: null, hard_deadline: null, priority: "normal", status: "active" }],
      projects: [
        { id: "study", name: "示例项目：纸桥模型", goal_id: "g", status: "active", archived_at: null },
        { id: "career", name: "示例项目：地图绘制", goal_id: "g", status: "active", archived_at: null },
        { id: "life", name: "示例项目：种子观察", goal_id: "g", status: "active", archived_at: null },
        { id: "skills", name: "示例项目：积木搭建", goal_id: "g", status: "active", archived_at: null },
        { id: "review", name: "示例项目：样品归档", goal_id: "g", status: "active", archived_at: null },
        { id: "old", name: "Unlinked legacy project", goal_id: null, status: "active", archived_at: null }
      ] as PlanSnapshot["projects"]
    });
    setup("outline");
    expect(await screen.findByRole("heading", { name: "未放入文件夹" })).toBeInTheDocument();
    expect(document.querySelectorAll(".plan-folder-group")).toHaveLength(1);
    const unfiled = document.querySelector(".plan-folder-group")!;
    for (const title of ["示例项目：纸桥模型", "示例项目：地图绘制", "示例项目：种子观察", "示例项目：积木搭建", "示例项目：样品归档"]) {
      expect(unfiled.textContent).toContain(title);
    }
    expect(screen.queryByText("Unlinked legacy project")).not.toBeInTheDocument();
  });
  it("does not offer a scope that can reintroduce unlinked legacy projects", async () => {
    vi.mocked(planService.read).mockResolvedValue({ ...structuredClone(initial),
      goals: [{ id: "g", parent_id: null, title: "Current plan", description: "", success_criteria: "", planned_start: null, planned_end: null, hard_deadline: null, priority: "normal", status: "active" }],
      projects: [
        { id: "current", name: "Current project", goal_id: "g", status: "active", archived_at: null },
        { id: "old", name: "Legacy project", goal_id: null, status: "active", archived_at: null }
      ] as PlanSnapshot["projects"]
    });
    setup("outline");
    await screen.findByRole("combobox", { name: "Current plan审查状态" });
    const outline = within(document.querySelector(".plan-outline") as HTMLElement);
    expect(await outline.findByText("Current project")).toBeInTheDocument();
    expect(outline.queryByText("Legacy project")).not.toBeInTheDocument();
    const scope = screen.getByRole("combobox", { name: "计划范围" });
    expect(scope.querySelector('option[value="all"]')).not.toBeInTheDocument();
    expect(scope.querySelector('option[value="unlinked"]')).not.toBeInTheDocument();
  });
  it("offers a working plan folder tree with bulk controls and new folder/note actions", async () => {
    const user = userEvent.setup();
    vi.mocked(planService.read).mockResolvedValue({ ...structuredClone(initial),
      goals: [{ id: "g", parent_id: null, title: "Current plan", description: "", success_criteria: "", planned_start: null, planned_end: null, hard_deadline: null, priority: "normal", status: "active" }],
      projects: [
        { id: "life", name: "示例项目：种子观察", goal_id: "g", status: "active", archived_at: null },
        { id: "career", name: "示例项目：地图绘制", goal_id: "g", status: "active", archived_at: null }
      ] as PlanSnapshot["projects"],
      nodes: [
        { id: "map-sample", project_id: "career", tree_id: "tree-career", parent_id: null, title: "制图试验", description: "", acceptance_criteria: "", node_type: "container", status: "not_started", planned_start: null, planned_end: null, deadline: null, estimate_minutes: null, scheduled_date: null, include_in_progress: 0 },
        { id: "map-sample-note", project_id: "career", tree_id: "tree-career", parent_id: "map-sample", title: "绘制样片", description: "", acceptance_criteria: "", node_type: "task", status: "not_started", planned_start: null, planned_end: null, deadline: null, estimate_minutes: null, scheduled_date: null, include_in_progress: 0 },
        { id: "garden-sample", project_id: "life", tree_id: "tree-life", parent_id: null, title: "观测分组", description: "", acceptance_criteria: "", node_type: "container", status: "not_started", planned_start: null, planned_end: null, deadline: null, estimate_minutes: null, scheduled_date: null, include_in_progress: 0 },
        { id: "garden-sample-note", project_id: "life", tree_id: "tree-life", parent_id: "garden-sample", title: "检查观测盒", description: "", acceptance_criteria: "", node_type: "task", status: "not_started", planned_start: null, planned_end: null, deadline: null, estimate_minutes: null, scheduled_date: null, include_in_progress: 0 }
      ]
    });
    setup("outline");
    const explorer = await screen.findByRole("complementary", { name: "计划文件夹" });
    expect(within(explorer).getByText("制图试验")).toBeInTheDocument();
    expect(within(explorer).getByText("绘制样片")).toBeInTheDocument();
    expect(within(explorer).getByText("观测分组")).toBeInTheDocument();
    expect(within(explorer).getByText("检查观测盒")).toBeInTheDocument();
    const roots = [...explorer.querySelectorAll<HTMLDetailsElement>("details.plan-file-project")];
    expect(roots.map(item => item.querySelector("summary")?.textContent)).toEqual(expect.arrayContaining([
      "示例项目：地图绘制", "示例项目：种子观察"
    ]));
    await user.click(within(explorer).getByRole("button", { name: "折叠所有文件夹" }));
    expect(roots.every(item => !item.open)).toBe(true);
    await user.click(within(explorer).getByRole("button", { name: "展开所有文件夹" }));
    expect(roots.every(item => item.open)).toBe(true);
    await user.click(within(explorer).getByRole("button", { name: "按名称降序" }));
    expect([...explorer.querySelectorAll("details.plan-file-project")].map(item => item.querySelector("summary")?.textContent)).toEqual([...roots].reverse().map(item => item.querySelector("summary")?.textContent));
    await user.click(within(explorer).getByRole("button", { name: "新建文件夹" }));
    expect(await screen.findByRole("heading", { name: "新增文件夹" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "取消" }));
    await user.click(within(explorer).getByRole("button", { name: "新建笔记" }));
    expect(await screen.findByRole("heading", { name: "新增笔记" })).toBeInTheDocument();
    expect(screen.queryByLabelText("预计投入（小时）")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("执行状态")).not.toBeInTheDocument();
  });
  it("persists project ratings from zero to five and orders the rating view from high to low", async () => {
    const user = userEvent.setup();
    folderCatalogMock.value = { folders: [{ id: "folder-a", name: "Folder A" }, { id: "folder-b", name: "Folder B" }], projectFolderIds: { "p-high": "folder-b", "p-middle": "folder-a", "p-zero": "folder-a" } };
    localStorage.setItem("scheduleos.plan-project-rating.v1", JSON.stringify({ "p-high": 5, "p-middle": 3 }));
    vi.mocked(planService.read).mockResolvedValue({ ...structuredClone(initial), goals: [{ id: "rating-goal", parent_id: null, title: "Rating goal", description: "", success_criteria: "", planned_start: null, planned_end: null, hard_deadline: null, priority: "normal", status: "active" }], projects: [
      { id: "p-zero", name: "Zero", goal_id: "rating-goal", description: "", status: "active", archived_at: null },
      { id: "p-middle", name: "Middle", goal_id: "rating-goal", description: "", status: "active", archived_at: null },
      { id: "p-high", name: "High", goal_id: "rating-goal", description: "", status: "active", archived_at: null }
    ] as PlanSnapshot["projects"] });
    setup("outline");
    await screen.findByRole("radiogroup", { name: "Zero个人评分" });
    expect(screen.getByRole("radiogroup", { name: "Zero个人评分" }).querySelectorAll('[aria-checked="true"]')).toHaveLength(0);
    await user.click(within(screen.getByRole("radiogroup", { name: "Zero个人评分" })).getByRole("radio", { name: "2/5" }));
    expect(JSON.parse(localStorage.getItem("scheduleos.plan-project-rating.v1") ?? "{}")["p-zero"]).toBe(2);
    await user.click(screen.getByRole("button", { name: "按星级查看" }));
    expect(screen.getByRole("button", { name: "按文件夹查看" })).toHaveAttribute("aria-pressed", "true");
    expect(Array.from(document.querySelectorAll(".plan-reference-item--project > details > summary strong"), node => node.textContent)).toEqual(["High", "Middle", "Zero"]);
  });
  it("keeps the weekly reference separate from action, goal and exchange controls", async () => {
    setup("weekly");
    await screen.findByRole("button", { name: "上一周" });
    expect(screen.queryByRole("button", { name: "新增目标" })).not.toBeInTheDocument();
    expect(screen.queryByRole("combobox", { name: "计划范围" })).not.toBeInTheDocument();
    expect(screen.queryByPlaceholderText("搜索行动与说明")).not.toBeInTheDocument();
    expect(screen.queryByRole("complementary", { name: "固定时段与计划交换" })).not.toBeInTheDocument();
    expect(planService.apply).not.toHaveBeenCalled();
    expect(planService.previewManual).not.toHaveBeenCalled();
  });
  it("shows concise planning fields instead of acceptance checklists and import boilerplate", async () => {
    vi.mocked(planService.read).mockResolvedValue({ ...structuredClone(initial),
      goals: [{ id: "g", parent_id: null, title: "长期方向", description: "AI生成、待本人审核的初次导入候选；不是已采用或已完成。来源：demo-outline.md。采用前先核最新快照。等待第一批纸张到齐。", success_criteria: "过时字段", planned_start: "2026-10-19", planned_end: "2026-12-01", hard_deadline: null, priority: "high", status: "draft" }],
      projects: [{ id: "p", goal_id: "g", name: "课程项目", description: "待采用草案；项目active为数据库容器默认值，不代表本人已承诺。先确认模型材料的尺寸决定后续分支。来源：demo-outline.md。", status: "active", archived_at: null, custom_color: "#34583f", current_progress: 40 }],
      nodes: [{ id: "n", project_id: "p", parent_id: null, tree_id: "t", title: "下一个片段", description: "完成 brief 表格", acceptance_criteria: "过时内容", node_type: "task", status: "not_started", planned_start: "2026-10-21", planned_end: "2026-10-23", deadline: null, estimate_minutes: 60, scheduled_date: null, include_in_progress: 0 }]
    });
    setup("outline");
    await waitFor(() => expect(document.querySelector(".plan-goal > summary strong")).toHaveTextContent("长期方向"));
    expect(within(document.querySelector(".plan-outline") as HTMLElement).getByText("下一个片段")).toBeInTheDocument();
    expect(screen.queryByText(/AI生成|待本人审核|待采用草案/)).not.toBeInTheDocument();
    expect(screen.getByText(/等待第一批纸张到齐/)).toBeInTheDocument();
    expect(screen.getByText(/先确认模型材料的尺寸/)).toBeInTheDocument();
    expect(screen.getByText(/当前进度 40%/)).toBeInTheDocument();
    expect(screen.getAllByText("计划区间")).not.toHaveLength(0);
    expect(screen.queryByText("成果如何验收")).not.toBeInTheDocument();
    expect(screen.queryByText("验收条件")).not.toBeInTheDocument();
  });
  it("keeps unlinked legacy actions out of the outline", async () => {
    const project = (id: string, goal_id: string | null) => ({ id, name: id, goal_id, archived_at: null, status: "active" } as PlanSnapshot["projects"][number]);
    const node = (id: string, project_id: string) => ({ id, project_id, parent_id: null, title: id, description: "", node_type: "task", status: "not_started", planned_start: null, planned_end: null, scheduled_date: null, deadline: null } as PlanNode);
    vi.mocked(planService.read).mockResolvedValue({ ...structuredClone(initial), goals: [{ id: "g", title: "我的方向", status: "draft" } as PlanSnapshot["goals"][number]], projects: [project("current-project", "g"), project("legacy-project", null)], nodes: [node("current-backlog", "current-project"), node("legacy-backlog", "legacy-project")] });
    setup("outline");
    const projectTitles = () => Array.from(document.querySelectorAll(".plan-reference-item--project > details > summary strong"), title => title.textContent);
    await waitFor(() => expect(projectTitles()).toContain("current-project"));
    expect(projectTitles()).not.toContain("legacy-project");
    expect(projectTitles()).toEqual(["current-project"]);
    expect(screen.queryByText("legacy-backlog")).not.toBeInTheDocument();
    expect(planService.apply).not.toHaveBeenCalled();
  });
  it("shows a fully localized post-read failure without concealing the loaded master", async () => {
    localStorage.setItem("scheduleos.locale", "en");
    try {
      render(<I18nProvider><MemoryRouter><PlanningPage view="outline" /></MemoryRouter></I18nProvider>);
      expect(await screen.findByRole("heading", { name: "Goal outline" })).toBeInTheDocument();
      expect(screen.queryByRole("complementary", { name: "Fixed times & plan exchange" })).not.toBeInTheDocument();
      expect(planService.listPackages).not.toHaveBeenCalled();
      expect(planService.exportSnapshot).not.toHaveBeenCalled();
    } finally { localStorage.clear(); }
  });
  it.each(["focus", "outline", "timeline"] as const)("keeps the %s English interface pure while preserving authored Chinese", async (view) => {
    localStorage.setItem("scheduleos.locale", "en");
    vi.mocked(planService.read).mockResolvedValue({ ...structuredClone(initial), goals: [{ id: "g", parent_id: null, title: "我的方向", description: "", success_criteria: "", planned_start: null, planned_end: null, hard_deadline: null, priority: "normal", status: "active" }], projects: [{ id: "p", name: "我的项目", goal_id: "g", description: "", status: "active", archived_at: null } as PlanSnapshot["projects"][number]], nodes: [{ id: "n", project_id: "p", parent_id: null, title: "我的行动", node_type: "task", planned_start: null, planned_end: null, description: "", status: "not_started", estimate_minutes: null } as PlanNode] });
    try {
      const { container } = render(<I18nProvider><MemoryRouter><PlanningPage view={view} /></MemoryRouter></I18nProvider>);
      await screen.findByRole("heading", { name: view === "focus" ? "Today / This week" : view === "outline" ? "Goal outline" : "Timeline" });
      if (view === "outline") expect(within(document.querySelector(".plan-outline") as HTMLElement).getByText("我的行动")).toBeInTheDocument();
      const authored = /我的项目|我的行动|我的方向/g;
      expect(container.textContent?.replace(authored, "")).not.toMatch(/[\u3400-\u9fff]/);
      for (const element of container.querySelectorAll("[aria-label],[title],[placeholder]")) {
        for (const attribute of ["aria-label", "title", "placeholder"]) {
          expect(element.getAttribute(attribute)?.replace(authored, "") ?? "").not.toMatch(/[\u3400-\u9fff]/);
        }
      }
    } finally { localStorage.clear(); }
  });
beforeEach(() => { folderCatalogMock.value = { folders: [], projectFolderIds: {} }; vi.clearAllMocks(); workTreeMock.load.mockResolvedValue({ project: {}, graph: { nodes: [] } }); vi.mocked(planService.read).mockResolvedValue(structuredClone(initial)); vi.mocked(planService.listPackages).mockResolvedValue({ exchange_directory: initial.exchange_directory, packages: [], snapshot_stale: false }); });
  it("previews an operations file against a fresh visible master without writing or exporting", async () => {
    const user = userEvent.setup();
    const operations = [{ entity: "goal", action: "upsert", id: "g", data: { title: "待审方向" } }];
    const fresh = { ...structuredClone(initial), revision: 8, snapshot_stale: true };
    const importedPreview = { ...preview, master_id: initial.master_id, base_revision: 8, current_revision: 8, candidate_snapshot: { ...fresh, revision: 9, goals: [{ id: "g", parent_id: null, title: "待审方向", description: "仅为候选", success_criteria: "本人核对", planned_start: null, planned_end: null, hard_deadline: null, priority: "normal" as const, status: "draft" as const }] } };
    vi.mocked(planService.previewManual).mockResolvedValue(importedPreview);
    setupDataSettings(); await screen.findByText("没有待采用的完整计划包");
    vi.mocked(planService.read).mockResolvedValue(fresh);
    const file = new File([JSON.stringify(operations)], "candidate-operations.json", { type: "application/json" });
    Object.defineProperty(file, "text", { value: async () => JSON.stringify(operations) });
    const input = screen.getByLabelText("预览候选操作文件");
    await user.upload(input, file);
    expect(await screen.findByText("仅为候选")).toBeInTheDocument();
    expect(planService.read).toHaveBeenCalledTimes(2);
    expect(planService.previewManual).toHaveBeenCalledWith(fresh, file.name, operations);
    expect(screen.queryByText(/主本已变化。这份计划已过期/)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "采用到主本" })).toBeDisabled();
    expect(planService.apply).not.toHaveBeenCalled();
    expect(planService.exportSnapshot).not.toHaveBeenCalled();
    expect(planService.configureExchange).not.toHaveBeenCalled();
    expect(input).toHaveValue("");
    await user.click(screen.getByRole("button", { name: "暂不采用" }));
    await user.upload(input, file);
    await waitFor(() => expect(planService.previewManual).toHaveBeenCalledTimes(2));
    expect(planService.apply).not.toHaveBeenCalled();
  });
  it("rejects complete packages instead of stripping their identity and rebinding them", async () => {
    const user = userEvent.setup(); setupDataSettings(); await screen.findByText("没有待采用的完整计划包");
    const content = JSON.stringify({ master_id: "old-master", base_revision: 1, operations: [{ entity: "goal", action: "upsert", id: "g", data: { title: "旧建议" } }] });
    const file = new File([content], "old.plan.json", { type: "application/json" });
    Object.defineProperty(file, "text", { value: async () => content });
    await user.upload(screen.getByLabelText("预览候选操作文件"), file);
    expect(await screen.findByRole("alert")).toHaveTextContent("仅接受顶层操作数组；完整计划包请放入交换目录，不会重新绑定旧版本。");
    expect(planService.read).toHaveBeenCalledOnce();
    expect(planService.previewManual).not.toHaveBeenCalled();
    expect(planService.apply).not.toHaveBeenCalled();
  });
  it("checks off a plan action through the existing worktree service without adding edit controls", async () => {
    const user = userEvent.setup();
    Object.defineProperty(window, "__TAURI_INTERNALS__", { configurable: true, value: {} });
    const workNode = { id: "n", treeId: "tree-p", title: "Morning run", description: "", status: "not_started", weight: 1, includeInProgress: true, isOptional: false, nodeType: "task", positionX: 40, positionY: 60, width: 220, height: 80, deadline: null, metadata: {}, scheduleEntryId: null, scheduledDate: null };
    vi.mocked(planService.read).mockResolvedValue({ ...structuredClone(initial),
      goals: [{ id: "g", parent_id: null, title: "Current plan", description: "", success_criteria: "", planned_start: null, planned_end: null, hard_deadline: null, priority: "normal", status: "active" }],
      projects: [{ id: "p", name: "Daily routine", goal_id: "g", archived_at: null } as PlanSnapshot["projects"][number]],
      nodes: [{ id: "n", project_id: "p", tree_id: "tree-p", parent_id: null, title: "Morning run", node_type: "task", planned_start: todayKey(), planned_end: todayKey(), description: "", status: "not_started" } as PlanNode],
      evidence: [{ id: "e", node_id: "n", schedule_id: null, source: "manual", note: "private evidence", locator: "", recorded_at: todayKey(), verification: "pending" }]
    });
    workTreeMock.load.mockResolvedValue({ project: { id: "p" }, graph: { nodes: [workNode] } });
    const { container } = render(<MemoryRouter><PlanningPage view="focus" /></MemoryRouter>);
    const check = await screen.findByRole("checkbox", { name: "Morning run" });
    expect(check).toHaveAttribute("aria-checked", "false");
    expect(check).toBeEnabled();
    await user.click(check);
    await waitFor(() => expect(workTreeMock.updateNode).toHaveBeenCalledWith("n", expect.objectContaining({ status: "completed" })));
    expect(container.querySelectorAll(".spring-check")).toHaveLength(1);
    expect(screen.queryByText("private evidence")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /编辑行动|追加证据|安排本周投入|打开画布|新增行动/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("combobox", { name: /审查状态/ })).not.toBeInTheDocument();
  });
  it("keeps an out-of-window ancestor so matching child actions remain visible", async () => {
    vi.mocked(planService.read).mockResolvedValue({ ...structuredClone(initial), goals: [{ id: "g", parent_id: null, title: "合成方向", description: "", success_criteria: "", planned_start: null, planned_end: null, hard_deadline: null, priority: "normal", status: "active" }], projects: [{ id: "p", name: "合成项目", goal_id: "g", archived_at: null } as PlanSnapshot["projects"][number]], nodes: [
      { id: "parent", project_id: "p", parent_id: null, title: "远期分组", node_type: "container", planned_start: "2030-01-01", planned_end: "2030-01-02", description: "" },
      { id: "child", project_id: "p", parent_id: "parent", title: "窗口内子行动", node_type: "task", planned_start: null, planned_end: null, description: "", status: "not_started" }
    ] as PlanNode[] });
    setup("outline");
    await screen.findByRole("combobox", { name: "合成方向审查状态" });
    const outline = within(document.querySelector(".plan-outline") as HTMLElement);
    expect(await outline.findByText("窗口内子行动")).toBeInTheDocument();
    expect(outline.getByText("远期分组")).toBeInTheDocument();
  });
  it("reveals exact before and after values before risk adoption", async () => {
    const user = userEvent.setup();
    vi.mocked(planService.listPackages).mockResolvedValue({ exchange_directory: initial.exchange_directory, snapshot_stale: false, packages: [{ name: "synthetic.plan.json", valid: true, error: null, package_id: "package", summary: "合成状态调整", already_applied: false }] });
    vi.mocked(planService.previewFile).mockResolvedValue({ ...preview, changes: [{ entity: "node", action: "upsert", id: "n", label: "合成行动", before: { status: "not_started" }, after: { status: "completed" } }] });
    setupDataSettings(); await user.click(await screen.findByRole("button", { name: "预览计划包" }));
    await user.click(await screen.findByText("查看字段新旧值"));
    expect(screen.getByLabelText("变更前")).toHaveTextContent("not_started");
    expect(screen.getByLabelText("变更后")).toHaveTextContent("completed");
    expect(screen.getByRole("button", { name: "采用到主本" })).toBeDisabled();
  });
  it("shows a rollback candidate as read-only content before adopting any change", async () => {
    const user = userEvent.setup();
    const candidate: PlanSnapshot = { ...structuredClone(initial), revision: 5, goals: [{ id: "candidate-goal", parent_id: null, title: "待审候选方向", description: "只在预览中存在", success_criteria: "经本人核验的成果", planned_start: null, planned_end: null, hard_deadline: null, priority: "normal", status: "draft" }] };
    vi.mocked(planService.listPackages).mockResolvedValue({ exchange_directory: initial.exchange_directory, snapshot_stale: false, packages: [{ name: "candidate.plan.json", valid: true, error: null, package_id: "package", summary: "合成候选", already_applied: false }] });
    vi.mocked(planService.previewFile).mockResolvedValue({ ...preview, master_id: initial.master_id, candidate_snapshot: candidate });
    setupDataSettings();
    await user.click(await screen.findByRole("button", { name: "预览计划包" }));
    expect(await screen.findByText("只在预览中存在")).toBeInTheDocument();
    expect(screen.getByText("经本人核验的成果")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "采用到主本" })).toBeDisabled();
    expect(planService.apply).not.toHaveBeenCalled();
    expect(screen.queryByText("变更已保存到主本。")).not.toBeInTheDocument();
  });
  it("does not invent hours in the empty master and keeps all five windows accessible", async () => {
    const user = userEvent.setup(); setup("outline");
    await screen.findByRole("heading", { name: "目标大纲" });
    for (const name of ["1 周", "1 个月", "3 个月", "1 年", "3 年"]) { const button = screen.getByRole("button", { name }); await user.click(button); expect(button).toHaveAttribute("aria-pressed", "true"); }
    expect(planService.previewManual).not.toHaveBeenCalled();
  });
  it("creates through preview and requires explicit confirmation before applying", async () => {
    const user = userEvent.setup(); vi.mocked(planService.previewManual).mockResolvedValue(preview); vi.mocked(planService.apply).mockResolvedValue({ package_id: "package", already_applied: false, revision: 5, snapshot_stale: false, export_error: null });
    setup("outline"); await screen.findByRole("heading", { name: "目标大纲" });
    await user.click(screen.getByRole("button", { name: "新增目标" }));
    await user.type(screen.getByLabelText("名称"), "合成验收目标");
    await user.click(screen.getByRole("button", { name: "预览变更" }));
    const adopt = await screen.findByRole("button", { name: "采用到主本" }); expect(adopt).toBeDisabled();
    expect(planService.previewManual).toHaveBeenCalledWith(expect.objectContaining({ revision: 4 }), "新增目标", [expect.objectContaining({ entity: "goal", action: "upsert", data: expect.objectContaining({ title: "合成验收目标" }) })]);
    await user.click(screen.getByRole("checkbox", { name: "我已核对字段新旧值，确认目标、实际状态、硬截止或重要承诺变更" })); await user.click(adopt);
    await waitFor(() => expect(planService.apply).toHaveBeenCalledWith(preview, true));
    expect(await screen.findByText("变更已保存到主本。")).toBeInTheDocument();
  });
  it("previews incoming packages without auto adoption and locks stale changes", async () => {
    const user = userEvent.setup(); vi.mocked(planService.listPackages).mockResolvedValue({ exchange_directory: initial.exchange_directory, snapshot_stale: false, packages: [{ name: "synthetic.plan.json", valid: true, error: null, package_id: "package", summary: "待采用合成包", already_applied: false }] });
    vi.mocked(planService.previewFile).mockResolvedValue({ ...preview, current_revision: 8 }); setupDataSettings();
    await user.click(await screen.findByRole("button", { name: "预览计划包" }));
    expect(planService.previewFile).toHaveBeenCalledWith("synthetic.plan.json");
    await user.click(screen.getByRole("checkbox")); expect(screen.getByRole("button", { name: "采用到主本" })).toBeDisabled();
    expect(planService.apply).not.toHaveBeenCalled(); expect(screen.getByText(/主本已变化/)).toBeInTheDocument();
  });
  it.each(["revision", "master_id"] as const)("locks an already confirmed preview when the live %s changes", async (field) => {
    const user = userEvent.setup();
    vi.mocked(planService.listPackages).mockResolvedValue({ exchange_directory: initial.exchange_directory, snapshot_stale: false, packages: [{ name: "review.plan.json", valid: true, error: null, package_id: "package", summary: "合成确认", already_applied: false }] });
    vi.mocked(planService.previewFile).mockResolvedValue({ ...preview, master_id: initial.master_id });
    setupDataSettings();
    await user.click(await screen.findByRole("button", { name: "预览计划包" }));
    await user.click(screen.getByRole("checkbox"));
    expect(screen.getByRole("button", { name: "采用到主本" })).toBeEnabled();
    vi.mocked(planService.read).mockResolvedValue({ ...structuredClone(initial), [field]: field === "revision" ? 5 : "another-master" });
    fireEvent(window, new Event("focus"));
    await waitFor(() => expect(planService.read).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.getByRole("button", { name: "采用到主本" })).toBeDisabled());
    expect(screen.getByText(/主本已变化/)).toBeInTheDocument();
    expect(planService.apply).not.toHaveBeenCalled();
  });
  it.each(["zh-CN", "en"])("reports a failed master read accurately with safe recovery routes in %s", async (locale) => {
    localStorage.setItem("scheduleos.locale", locale);
    const cause = "行动元数据损坏；已保留原数据，无法读取或修改固定开始时间。";
    vi.mocked(planService.read).mockRejectedValue(new Error(cause));
    try {
      const { container } = render(<I18nProvider><MemoryRouter><PlanningPage view="outline" /></MemoryRouter></I18nProvider>);
      expect(await screen.findByRole("heading", { name: locale === "en" ? "Unable to load your plan" : "暂时无法读取计划" })).toBeInTheDocument();
      expect(screen.getByRole("alert")).toHaveTextContent(locale === "en" ? "The action metadata is damaged. The original data was preserved; its fixed start time cannot be read or modified." : cause);
      expect(screen.getByText(locale === "en" ? "The local plan data could not be read. Review the error above and try again. This page will not create demo data or overwrite existing projects." : "无法读取本机计划数据。请先查看上方错误并重新读取；此页面不会创建演示数据或覆盖现有项目。")).toBeInTheDocument();
      expect(screen.getByText(locale === "en" ? "To restore a backup, open Data migration and recovery in Settings, verify the package, then confirm the restore. Do not replace the database while it is in use." : "如需恢复备份，请打开设置中的“数据迁移与恢复”，核对数据包后再确认恢复；不要手动替换正在使用的数据库。")).toBeInTheDocument();
      expect(screen.getByRole("link", { name: locale === "en" ? "Open data recovery settings" : "打开数据恢复设置" })).toHaveAttribute("href", "/settings");
      expect(screen.getByRole("link", { name: locale === "en" ? "Open calendar" : "打开原日历" })).toHaveAttribute("href", "/calendar");
      expect(screen.queryByText(/计划功能需要桌面应用|Planning requires the desktop app/)).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: locale === "en" ? "Add action" : "新增行动" })).not.toBeInTheDocument();
      expect(screen.queryByRole("complementary", { name: locale === "en" ? "Fixed times & plan exchange" : "固定时段与计划交换" })).not.toBeInTheDocument();
      expect(planService.listPackages).not.toHaveBeenCalled();
      expect(planService.apply).not.toHaveBeenCalled();
      expect(planService.exportSnapshot).not.toHaveBeenCalled();
      if (locale === "en") expect(container.textContent).not.toMatch(/[\u3400-\u9fff]/);
      vi.mocked(planService.read).mockResolvedValue(structuredClone(initial));
      await userEvent.click(within(screen.getByRole("alert")).getByRole("button", { name: locale === "en" ? "Reload" : "重试读取" }));
      expect(await screen.findByRole("heading", { name: locale === "en" ? "Goal outline" : "目标大纲" })).toBeInTheDocument();
      expect(planService.read).toHaveBeenCalledTimes(2);
      expect(screen.queryByRole("heading", { name: locale === "en" ? "Unable to load your plan" : "暂时无法读取计划" })).not.toBeInTheDocument();
    } finally { localStorage.clear(); }
  });
  it("exports stale feedback after reading without pretending an export failure lost the master", async () => {
    vi.mocked(planService.read).mockResolvedValue({ ...structuredClone(initial), snapshot_stale: true });
    vi.mocked(planService.exportSnapshot).mockRejectedValue(new Error("合成导出失败")); setupDataSettings();
    expect(await screen.findByText(/主本已读取，但反馈快照导出失败/)).toBeInTheDocument();
    expect(screen.getByText("没有待采用的完整计划包")).toBeInTheDocument();
    expect(planService.exportSnapshot).toHaveBeenCalledOnce();
  });
  it.each(["zh-CN", "en"])("keeps legacy actions visible with an honest metadata warning in %s", async (locale) => {
    localStorage.setItem("scheduleos.locale", locale);
    const warning = "行动元数据损坏；已保留原数据，无法读取或修改固定开始时间。";
    vi.mocked(planService.read).mockResolvedValue({ ...structuredClone(initial),
      goals: [{ id: "g", parent_id: null, title: "合成方向", description: "", success_criteria: "", planned_start: null, planned_end: null, hard_deadline: null, priority: "normal", status: "active" }],
      projects: [{ id: "p", name: "合成项目", goal_id: "g", archived_at: null } as PlanSnapshot["projects"][number]],
      nodes: [
        { id: "legacy", project_id: "p", parent_id: null, title: "合成旧行动", description: "保留原始内容", node_type: "task", status: "not_started", planned_start: null, planned_end: null, appointment_start_minute: null, metadata_warning: warning },
        { id: "valid", project_id: "p", parent_id: null, title: "合成可用行动", description: "", node_type: "task", status: "not_started", planned_start: null, planned_end: null, appointment_start_minute: null }
      ] as PlanNode[] });
    try {
      const { container } = render(<I18nProvider><MemoryRouter><PlanningPage view="outline" /></MemoryRouter></I18nProvider>);
      await screen.findByRole("combobox", { name: locale === "en" ? "合成方向 review status" : "合成方向审查状态" });
      const outline = within(document.querySelector(".plan-outline") as HTMLElement);
      expect(await outline.findByText("合成旧行动")).toBeInTheDocument();
      expect(outline.getByText("合成可用行动")).toBeInTheDocument();
      expect(outline.getByText("保留原始内容")).toBeInTheDocument();
      const status = screen.getByRole("status");
      expect(status).toHaveTextContent(locale === "en" ? "Action metadata needs review" : "行动元数据需要核对");
      expect(status).toHaveTextContent(locale === "en" ? "1 legacy actions have metadata that the current parser cannot read, or an invalid fixed-start minute. The original values are unchanged, so each read repeats this warning. This does not mean the plan master is missing or that original content was lost." : "有 1 个旧行动的扩展元数据不符合当前解析规则，或固定开始分钟无效。原值未修改；每次读取都会重新检查，所以提示会持续显示。这不是主本缺失，也不能据此断定原始内容丢失。");
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
      expect(screen.queryByRole("heading", { name: locale === "en" ? "Unable to load your plan" : "暂时无法读取计划" })).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: locale === "en" ? "Add action" : "新增行动" })).not.toBeInTheDocument();
      expect(screen.getByRole("link", { name: locale === "en" ? "Open data recovery settings" : "打开数据恢复设置" })).toHaveAttribute("href", "/settings");
      expect(planService.apply).not.toHaveBeenCalled();
      if (locale === "en") expect(container.textContent?.replace(/合成方向|合成项目|合成旧行动|合成可用行动|保留原始内容/g, "")).not.toMatch(/[\u3400-\u9fff]/);
    } finally { localStorage.clear(); }
  });
});
