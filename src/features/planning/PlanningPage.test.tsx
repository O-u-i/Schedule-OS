import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PlanningPage } from "./PlanningPage";
import { planService } from "./planService";
import type { PlanNode, PlanSnapshot } from "./types";
import { I18nProvider } from "../../shared/i18n";

vi.mock("./planService", () => ({ planService: { read: vi.fn(), listPackages: vi.fn(), previewFile: vi.fn(), previewManual: vi.fn(), apply: vi.fn(), configureExchange: vi.fn(), exportSnapshot: vi.fn() } }));
vi.mock("../../infrastructure/events/dataChangeBus", () => ({ subscribeDataChanged: vi.fn(async () => vi.fn()) }));
const initial: PlanSnapshot = { master_id: "synthetic-master", revision: 4, exported_at: "2026-10-19", exchange_directory: "C:/synthetic-exchange", snapshot_stale: false, goals: [], projects: [], nodes: [], commitments: [], budgets: [], constraints: [], evidence: [] };
const preview = { preview_token: "bound-token", package_id: "package", summary: "合成验收目标", base_revision: 4, current_revision: 4, already_applied: false, changes: [{ entity: "goal" as const, action: "upsert", id: "g", label: "合成验收目标" }], risks: ["改变目标需要确认"], requires_confirmation: true };
const setup = (view?: "focus" | "outline" | "timeline" | "weekly") => render(<MemoryRouter><PlanningPage view={view} /></MemoryRouter>);

describe("planning workbench user paths", () => {
  it("shows a selected nested goal and all its descendants without sibling projects", async () => {
    const goal = (id: string, parent_id: string | null) => ({ id, parent_id, title: id, status: "draft" });
    vi.mocked(planService.read).mockResolvedValue({ ...structuredClone(initial),
      goals: [goal("root", null), goal("child", "root"), goal("grandchild", "child"), goal("sibling", "root")] as PlanSnapshot["goals"],
      projects: ["root", "child", "grandchild", "sibling"].map(id => ({ id: `p-${id}`, goal_id: id, name: `project-${id}`, status: "active", archived_at: null })) as PlanSnapshot["projects"] });
    setup("outline");
    await screen.findByText("project-grandchild");
    fireEvent.change(screen.getByLabelText("计划范围"), { target: { value: "child" } });
    expect(screen.getByText("project-child")).toBeInTheDocument();
    expect(screen.getByText("project-grandchild")).toBeInTheDocument();
    expect(screen.queryByText("project-sibling")).not.toBeInTheDocument();
    expect(screen.queryByText("project-root")).not.toBeInTheDocument();
    expect(planService.apply).not.toHaveBeenCalled();
  });
  it("keeps the weekly reference separate from action, goal and exchange controls", async () => {
    setup("weekly");
    await screen.findByRole("button", { name: "上一周" });
    expect(screen.queryByRole("button", { name: "新增目标" })).not.toBeInTheDocument();
    expect(screen.queryByRole("combobox", { name: "计划范围" })).not.toBeInTheDocument();
    expect(screen.queryByPlaceholderText("搜索行动与说明")).not.toBeInTheDocument();
    expect(screen.queryByRole("complementary", { name: "本周容量与计划交换" })).not.toBeInTheDocument();
    expect(planService.apply).not.toHaveBeenCalled();
    expect(planService.previewManual).not.toHaveBeenCalled();
  });
  it("defaults to goal-linked plans and keeps undated legacy backlog out of the dated list", async () => {
    const project = (id: string, goal_id: string | null) => ({ id, name: id, goal_id, archived_at: null, status: "active" } as PlanSnapshot["projects"][number]);
    const node = (id: string, project_id: string) => ({ id, project_id, parent_id: null, title: id, description: "", node_type: "task", status: "not_started", planned_start: null, planned_end: null, scheduled_date: null, deadline: null } as PlanNode);
    vi.mocked(planService.read).mockResolvedValue({ ...structuredClone(initial), goals: [{ id: "g", title: "我的方向", status: "draft" } as PlanSnapshot["goals"][number]], projects: [project("current-project", "g"), project("legacy-project", null)], nodes: [node("current-backlog", "current-project"), node("legacy-backlog", "legacy-project")] });
    setup();
    expect(await screen.findByText("current-backlog")).toBeInTheDocument();
    expect(screen.queryByText("legacy-backlog")).not.toBeInTheDocument();
    expect(within(screen.getByRole("region", { name: "待排期行动" })).getByText("current-backlog")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("计划范围"), { target: { value: "all" } });
    expect(screen.getByText("legacy-backlog")).toBeInTheDocument();
    expect(planService.apply).not.toHaveBeenCalled();
  });
  it("shows a fully localized post-read failure without concealing the loaded master", async () => {
    localStorage.setItem("scheduleos.locale", "en");
    vi.mocked(planService.listPackages).mockRejectedValue(new Error("交换目录不存在。"));
    try {
      render(<I18nProvider><MemoryRouter><PlanningPage /></MemoryRouter></I18nProvider>);
      expect(await screen.findByRole("alert")).toHaveTextContent("The plan master was read, but the exchange directory is unavailable: The exchange directory does not exist.");
      expect(screen.getByText("Capacity not verified")).toBeInTheDocument();
    } finally { localStorage.clear(); }
  });
  it.each(["focus", "outline", "timeline"] as const)("keeps the %s English interface pure while preserving authored Chinese", async (view) => {
    localStorage.setItem("scheduleos.locale", "en");
    vi.mocked(planService.read).mockResolvedValue({ ...structuredClone(initial), projects: [{ id: "p", name: "我的项目", description: "", status: "active", archived_at: null } as PlanSnapshot["projects"][number]], nodes: [{ id: "n", project_id: "p", parent_id: null, title: "我的行动", node_type: "task", planned_start: null, planned_end: null, description: "", status: "not_started", estimate_minutes: null } as PlanNode] });
    try {
      const { container } = render(<I18nProvider><MemoryRouter><PlanningPage view={view} /></MemoryRouter></I18nProvider>);
      await screen.findByText("Capacity not verified");
      if (view !== "timeline") expect(screen.getByText("我的行动")).toBeInTheDocument();
      const authored = /我的项目|我的行动/g;
      expect(container.textContent?.replace(authored, "")).not.toMatch(/[\u3400-\u9fff]/);
      for (const element of container.querySelectorAll("[aria-label],[title],[placeholder]")) {
        for (const attribute of ["aria-label", "title", "placeholder"]) {
          expect(element.getAttribute(attribute)?.replace(authored, "") ?? "").not.toMatch(/[\u3400-\u9fff]/);
        }
      }
    } finally { localStorage.clear(); }
  });
  beforeEach(() => { vi.clearAllMocks(); vi.mocked(planService.read).mockResolvedValue(structuredClone(initial)); vi.mocked(planService.listPackages).mockResolvedValue({ exchange_directory: initial.exchange_directory, packages: [], snapshot_stale: false }); });
  it("previews an operations file against a fresh visible master without writing or exporting", async () => {
    const user = userEvent.setup();
    const operations = [{ entity: "goal", action: "upsert", id: "g", data: { title: "待审方向" } }];
    const fresh = { ...structuredClone(initial), revision: 8, snapshot_stale: true };
    const importedPreview = { ...preview, master_id: initial.master_id, base_revision: 8, current_revision: 8, candidate_snapshot: { ...fresh, revision: 9, goals: [{ id: "g", parent_id: null, title: "待审方向", description: "仅为候选", success_criteria: "本人核对", planned_start: null, planned_end: null, hard_deadline: null, priority: "normal" as const, status: "draft" as const }] } };
    vi.mocked(planService.previewManual).mockResolvedValue(importedPreview);
    setup(); await screen.findByText("容量未核验");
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
    const user = userEvent.setup(); setup(); await screen.findByText("容量未核验");
    const content = JSON.stringify({ master_id: "old-master", base_revision: 1, operations: [{ entity: "goal", action: "upsert", id: "g", data: { title: "旧建议" } }] });
    const file = new File([content], "old.plan.json", { type: "application/json" });
    Object.defineProperty(file, "text", { value: async () => content });
    await user.upload(screen.getByLabelText("预览候选操作文件"), file);
    expect(await screen.findByRole("alert")).toHaveTextContent("仅接受顶层操作数组；完整计划包请放入交换目录，不会重新绑定旧版本。");
    expect(planService.read).toHaveBeenCalledOnce();
    expect(planService.previewManual).not.toHaveBeenCalled();
    expect(planService.apply).not.toHaveBeenCalled();
  });
  it.each(["zh-CN", "en"])("localizes known evidence sources in %s without translating source data", async (locale) => {
    localStorage.setItem("scheduleos.locale", locale);
    vi.mocked(planService.read).mockResolvedValue({ ...structuredClone(initial), projects: [{ id: "p", name: "设置", archived_at: null } as PlanSnapshot["projects"][number]], nodes: [{ id: "n", project_id: "p", parent_id: null, title: "保留原文", node_type: "task", planned_start: null, planned_end: null, description: "", status: "not_started" } as PlanNode], evidence: ["manual", "codex", "自定义来源", "constructor", "toString", "__proto__"].map((source, index) => ({ id: String(index), node_id: "n", schedule_id: null, source, note: "证据原文", locator: "", recorded_at: "2026-10-19", verification: "pending" })) });
    render(<I18nProvider><MemoryRouter><PlanningPage /></MemoryRouter></I18nProvider>);
    await screen.findByText("保留原文");
    expect(screen.getByText(locale === "en" ? /Manual entry/ : /手动记录/)).toBeInTheDocument();
    expect(screen.getByText(locale === "en" ? /Codex entry/ : /Codex 记录/)).toBeInTheDocument();
    expect(screen.getByText(/自定义来源/)).toBeInTheDocument();
    expect(screen.getAllByText("证据原文")).toHaveLength(6);
    for (const source of ["constructor", "toString", "__proto__"]) expect(screen.getByText(new RegExp(source))).toBeInTheDocument();
    localStorage.clear();
  });
  it("keeps an out-of-window ancestor so matching child actions remain visible", async () => {
    vi.mocked(planService.read).mockResolvedValue({ ...structuredClone(initial), projects: [{ id: "p", name: "合成项目", archived_at: null } as PlanSnapshot["projects"][number]], nodes: [
      { id: "parent", project_id: "p", parent_id: null, title: "远期分组", node_type: "container", planned_start: "2030-01-01", planned_end: "2030-01-02", description: "" },
      { id: "child", project_id: "p", parent_id: "parent", title: "窗口内子行动", node_type: "task", planned_start: null, planned_end: null, description: "", status: "not_started" }
    ] as PlanNode[] });
    setup("outline");
    expect(await screen.findByText("窗口内子行动")).toBeInTheDocument();
    expect(screen.getByText("远期分组")).toBeInTheDocument();
  });
  it("reveals exact before and after values before risk adoption", async () => {
    const user = userEvent.setup();
    vi.mocked(planService.listPackages).mockResolvedValue({ exchange_directory: initial.exchange_directory, snapshot_stale: false, packages: [{ name: "synthetic.plan.json", valid: true, error: null, package_id: "package", summary: "合成状态调整" }] });
    vi.mocked(planService.previewFile).mockResolvedValue({ ...preview, changes: [{ entity: "node", action: "upsert", id: "n", label: "合成行动", before: { status: "not_started" }, after: { status: "completed" } }] });
    setup(); await user.click(await screen.findByRole("button", { name: "预览计划包" }));
    await user.click(await screen.findByText("查看字段新旧值"));
    expect(screen.getByLabelText("变更前")).toHaveTextContent("not_started");
    expect(screen.getByLabelText("变更后")).toHaveTextContent("completed");
    expect(screen.getByRole("button", { name: "采用到主本" })).toBeDisabled();
  });
  it("shows a rollback candidate as read-only content before adopting any change", async () => {
    const user = userEvent.setup();
    const candidate: PlanSnapshot = { ...structuredClone(initial), revision: 5, goals: [{ id: "candidate-goal", parent_id: null, title: "待审候选方向", description: "只在预览中存在", success_criteria: "经本人核验的成果", planned_start: null, planned_end: null, hard_deadline: null, priority: "normal", status: "draft" }] };
    vi.mocked(planService.listPackages).mockResolvedValue({ exchange_directory: initial.exchange_directory, snapshot_stale: false, packages: [{ name: "candidate.plan.json", valid: true, error: null, package_id: "package", summary: "合成候选" }] });
    vi.mocked(planService.previewFile).mockResolvedValue({ ...preview, master_id: initial.master_id, candidate_snapshot: candidate });
    setup();
    await user.click(await screen.findByRole("button", { name: "预览计划包" }));
    expect(await screen.findByText("只在预览中存在")).toBeInTheDocument();
    expect(screen.getByText("经本人核验的成果")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "采用到主本" })).toBeDisabled();
    expect(planService.apply).not.toHaveBeenCalled();
    expect(screen.queryByText("变更已保存到主本。")).not.toBeInTheDocument();
  });
  it("does not invent hours in the empty master and keeps all five windows accessible", async () => {
    const user = userEvent.setup(); setup();
    expect(await screen.findByText("容量未核验")).toBeInTheDocument();
    expect(screen.getByText("没有待采用的完整计划包")).toBeInTheDocument();
    for (const name of ["1 周", "1 个月", "3 个月", "1 年", "3 年"]) { const button = screen.getByRole("button", { name }); await user.click(button); expect(button).toHaveAttribute("aria-pressed", "true"); }
    expect(planService.previewManual).not.toHaveBeenCalled();
  });
  it("creates through preview and requires explicit confirmation before applying", async () => {
    const user = userEvent.setup(); vi.mocked(planService.previewManual).mockResolvedValue(preview); vi.mocked(planService.apply).mockResolvedValue({ package_id: "package", already_applied: false, revision: 5, snapshot_stale: false, export_error: null });
    setup(); await screen.findByText("容量未核验");
    await user.click(screen.getByRole("button", { name: "新增目标" }));
    await user.type(screen.getByLabelText("名称"), "合成验收目标");
    await user.click(screen.getByRole("button", { name: "预览变更" }));
    const adopt = await screen.findByRole("button", { name: "采用到主本" }); expect(adopt).toBeDisabled();
    expect(planService.previewManual).toHaveBeenCalledWith(expect.objectContaining({ revision: 4 }), "新增目标", [expect.objectContaining({ entity: "goal", action: "upsert", data: expect.objectContaining({ title: "合成验收目标" }) })]);
    await user.click(screen.getByRole("checkbox")); await user.click(adopt);
    await waitFor(() => expect(planService.apply).toHaveBeenCalledWith(preview, true));
    expect(await screen.findByText("变更已保存到主本。")).toBeInTheDocument();
  });
  it("previews incoming packages without auto adoption and locks stale changes", async () => {
    const user = userEvent.setup(); vi.mocked(planService.listPackages).mockResolvedValue({ exchange_directory: initial.exchange_directory, snapshot_stale: false, packages: [{ name: "synthetic.plan.json", valid: true, error: null, package_id: "package", summary: "待采用合成包" }] });
    vi.mocked(planService.previewFile).mockResolvedValue({ ...preview, current_revision: 8 }); setup();
    await user.click(await screen.findByRole("button", { name: "预览计划包" }));
    expect(planService.previewFile).toHaveBeenCalledWith("synthetic.plan.json");
    await user.click(screen.getByRole("checkbox")); expect(screen.getByRole("button", { name: "采用到主本" })).toBeDisabled();
    expect(planService.apply).not.toHaveBeenCalled(); expect(screen.getByText(/主本已变化/)).toBeInTheDocument();
  });
  it.each(["revision", "master_id"] as const)("locks an already confirmed preview when the live %s changes", async (field) => {
    const user = userEvent.setup();
    vi.mocked(planService.listPackages).mockResolvedValue({ exchange_directory: initial.exchange_directory, snapshot_stale: false, packages: [{ name: "review.plan.json", valid: true, error: null, package_id: "package", summary: "合成确认" }] });
    vi.mocked(planService.previewFile).mockResolvedValue({ ...preview, master_id: initial.master_id });
    setup();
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
      const { container } = render(<I18nProvider><MemoryRouter><PlanningPage /></MemoryRouter></I18nProvider>);
      expect(await screen.findByRole("heading", { name: locale === "en" ? "Unable to load your plan" : "暂时无法读取计划" })).toBeInTheDocument();
      expect(screen.getByRole("alert")).toHaveTextContent(locale === "en" ? "The action metadata is damaged. The original data was preserved; its fixed start time cannot be read or modified." : cause);
      expect(screen.getByText(locale === "en" ? "The local plan data could not be read. Review the error above and try again. This page will not create demo data or overwrite existing projects." : "无法读取本机计划数据。请先查看上方错误并重新读取；此页面不会创建演示数据或覆盖现有项目。")).toBeInTheDocument();
      expect(screen.getByText(locale === "en" ? "To restore a backup, open Data migration and recovery in Settings, verify the package, then confirm the restore. Do not replace the database while it is in use." : "如需恢复备份，请打开设置中的“数据迁移与恢复”，核对数据包后再确认恢复；不要手动替换正在使用的数据库。")).toBeInTheDocument();
      expect(screen.getByRole("link", { name: locale === "en" ? "Open data recovery settings" : "打开数据恢复设置" })).toHaveAttribute("href", "/settings");
      expect(screen.getByRole("link", { name: locale === "en" ? "Open calendar" : "打开原日历" })).toHaveAttribute("href", "/calendar");
      expect(screen.queryByText(/计划功能需要桌面应用|Planning requires the desktop app/)).not.toBeInTheDocument();
      expect(screen.getByRole("button", { name: locale === "en" ? "Add action" : "新增行动" })).toBeDisabled();
      expect(screen.queryByText(locale === "en" ? "Capacity not verified" : "容量未核验")).not.toBeInTheDocument();
      expect(planService.listPackages).not.toHaveBeenCalled();
      expect(planService.apply).not.toHaveBeenCalled();
      expect(planService.exportSnapshot).not.toHaveBeenCalled();
      if (locale === "en") expect(container.textContent).not.toMatch(/[\u3400-\u9fff]/);
      vi.mocked(planService.read).mockResolvedValue(structuredClone(initial));
      await userEvent.click(within(screen.getByRole("alert")).getByRole("button", { name: locale === "en" ? "Reload" : "重试读取" }));
      expect(await screen.findByText(locale === "en" ? "Capacity not verified" : "容量未核验")).toBeInTheDocument();
      expect(planService.read).toHaveBeenCalledTimes(2);
      expect(screen.queryByRole("heading", { name: locale === "en" ? "Unable to load your plan" : "暂时无法读取计划" })).not.toBeInTheDocument();
    } finally { localStorage.clear(); }
  });
  it("exports stale feedback after reading without pretending an export failure lost the master", async () => {
    vi.mocked(planService.read).mockResolvedValue({ ...structuredClone(initial), snapshot_stale: true });
    vi.mocked(planService.exportSnapshot).mockRejectedValue(new Error("合成导出失败")); setup();
    expect(await screen.findByText(/主本已读取，但反馈快照导出失败/)).toBeInTheDocument();
    expect(screen.getByText("容量未核验")).toBeInTheDocument();
    expect(planService.exportSnapshot).toHaveBeenCalledOnce();
  });
  it.each(["zh-CN", "en"])("keeps legacy actions visible with an honest metadata warning in %s", async (locale) => {
    localStorage.setItem("scheduleos.locale", locale);
    const warning = "行动元数据损坏；已保留原数据，无法读取或修改固定开始时间。";
    vi.mocked(planService.read).mockResolvedValue({ ...structuredClone(initial),
      projects: [{ id: "p", name: "合成项目", archived_at: null } as PlanSnapshot["projects"][number]],
      nodes: [
        { id: "legacy", project_id: "p", parent_id: null, title: "合成旧行动", description: "保留原始内容", node_type: "task", status: "not_started", planned_start: null, planned_end: null, appointment_start_minute: null, metadata_warning: warning },
        { id: "valid", project_id: "p", parent_id: null, title: "合成可用行动", description: "", node_type: "task", status: "not_started", planned_start: null, planned_end: null, appointment_start_minute: null }
      ] as PlanNode[] });
    try {
      const { container } = render(<I18nProvider><MemoryRouter><PlanningPage /></MemoryRouter></I18nProvider>);
      expect(await screen.findByText("合成旧行动")).toBeInTheDocument();
      expect(screen.getByText("合成可用行动")).toBeInTheDocument();
      expect(screen.getByText("保留原始内容")).toBeInTheDocument();
      const status = screen.getByRole("status");
      expect(status).toHaveTextContent(locale === "en" ? "Action metadata needs review" : "行动元数据需要核对");
      expect(status).toHaveTextContent(locale === "en" ? "Some legacy action metadata could not be read (1 affected). The original data was preserved. Those actions are read-only in the plan editor; their fixed start times need review. Effort and execution evidence can still be recorded." : "有 1 个旧行动的扩展信息无法解析；原始数据已保留。这些行动在计划编辑器中暂只读，固定开始时间待核；仍可记录投入与执行证据。");
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
      expect(screen.queryByRole("heading", { name: locale === "en" ? "Unable to load your plan" : "暂时无法读取计划" })).not.toBeInTheDocument();
      expect(screen.getByRole("button", { name: locale === "en" ? "Add action" : "新增行动" })).toBeEnabled();
      expect(screen.getByRole("link", { name: locale === "en" ? "Open data recovery settings" : "打开数据恢复设置" })).toHaveAttribute("href", "/settings");
      expect(planService.apply).not.toHaveBeenCalled();
      if (locale === "en") expect(container.textContent?.replace(/合成项目|合成旧行动|合成可用行动|保留原始内容/g, "")).not.toMatch(/[\u3400-\u9fff]/);
    } finally { localStorage.clear(); }
  });
});
