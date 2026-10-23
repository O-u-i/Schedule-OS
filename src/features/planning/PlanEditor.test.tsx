import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { PlanEditor, type EditorTarget } from "./PlanEditor";
import type { PlanNode, PlanSnapshot } from "./types";
import { I18nProvider, useI18n } from "../../shared/i18n";
function LanguageControl() {
  const { locale, setLocale } = useI18n();
  return <button aria-label="language" onClick={() => setLocale(locale === "en" ? "zh-CN" : "en")}>{locale}</button>;
}
const base = { master_id: "synthetic", revision: 1, goals: [], projects: [{ id: "p", name: "合成项目", archived_at: null }], nodes: [], commitments: [], budgets: [], constraints: [], evidence: [] } as unknown as PlanSnapshot;
describe("manual editing matches the accepted package whitelist", () => {
  it.each(["zh-CN", "en"])("keeps unreadable legacy metadata read-only in %s", async (locale) => {
    localStorage.setItem("scheduleos.locale", locale);
    const onPreview = vi.fn();
    try {
      render(<I18nProvider><PlanEditor target={{ kind: "node", value: { id: "bad", title: "用户原文", project_id: "p", metadata_warning: "unreadable" } as PlanNode }} snapshot={base} today="2026-10-20" busy={false} onClose={vi.fn()} onPreview={onPreview} /></I18nProvider>);
      expect(screen.getByRole("status")).toHaveTextContent(locale === "en" ? "read-only" : "暂只读");
      expect(screen.getByText("用户原文")).toBeInTheDocument();
      expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: locale === "en" ? "Preview changes" : "预览变更" })).not.toBeInTheDocument();
      expect(onPreview).not.toHaveBeenCalled();
    } finally { localStorage.clear(); }
  });
  it.each(["goal", "project", "node", "budget", "constraint", "evidence", "commitment"] as const)("keeps the %s English dialog pure without translating user content", (kind) => {
    localStorage.setItem("scheduleos.locale", "en");
    const target = { kind, node: { id: "n", title: "用户行动" } as PlanNode } as EditorTarget;
    try {
      const { container } = render(<I18nProvider><PlanEditor target={target} snapshot={base} today="2026-10-19" busy={false} onClose={vi.fn()} onPreview={vi.fn()} /></I18nProvider>);
      expect(screen.getByRole("dialog")).toBeInTheDocument();
      const authored = /合成项目|用户行动/g;
      expect(container.textContent?.replace(authored, "")).not.toMatch(/[\u3400-\u9fff]/);
      for (const element of container.querySelectorAll("[aria-label],[title],[placeholder]")) {
        for (const attribute of ["aria-label", "title", "placeholder"]) {
          expect(element.getAttribute(attribute)?.replace(authored, "") ?? "").not.toMatch(/[\u3400-\u9fff]/);
        }
      }
    } finally { localStorage.clear(); }
  });
  it("keeps an unsaved real form and user content intact across language changes", async () => {
    localStorage.clear();
    const user = userEvent.setup(); const onPreview = vi.fn(async () => undefined);
    render(<I18nProvider><LanguageControl /><PlanEditor target={{ kind: "goal" }} snapshot={base} today="2026-10-19" busy={false} onClose={vi.fn()} onPreview={onPreview} /></I18nProvider>);
    const name = screen.getByLabelText("名称");
    await user.type(name, "设置");
    await user.type(screen.getByLabelText("说明 / 下一步"), "用户草稿，不应翻译");
    await user.click(screen.getByRole("button", { name: "language" }));
    expect(screen.getByLabelText("Name")).toBe(name);
    expect(name).toHaveValue("设置");
    expect(screen.getByLabelText("Description / Next step")).toHaveValue("用户草稿，不应翻译");
    expect(onPreview).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Preview changes" }));
    await waitFor(() => expect(onPreview).toHaveBeenCalledWith("Add goal", [expect.objectContaining({ data: expect.objectContaining({ title: "设置", description: "用户草稿，不应翻译" }) })]));
  });
  it("preserves milestone identity when editing an existing action", async () => {
    const user = userEvent.setup(); const onPreview = vi.fn(async () => undefined);
    render(<PlanEditor target={{ kind: "node", value: { id: "n", project_id: "p", title: "合成里程碑", node_type: "milestone", status: "not_started" } as PlanNode }} snapshot={base} today="2026-10-19" busy={false} onClose={vi.fn()} onPreview={onPreview} />);
    await user.click(screen.getByRole("button", { name: "预览变更" }));
    await waitFor(() => expect(onPreview).toHaveBeenCalledWith("编辑行动", [expect.objectContaining({ data: expect.objectContaining({ node_type: "milestone" }) })]));
  });
  it("creates folders without scheduling fields", async () => {
    const user = userEvent.setup(); const onPreview = vi.fn(async () => undefined);
    render(<PlanEditor target={{ kind: "node", projectId: "p", parentId: null, nodeType: "container" }} snapshot={base} today="2026-10-19" busy={false} onClose={vi.fn()} onPreview={onPreview} />);
    await user.type(screen.getByLabelText("文件夹名称"), "雅思");
    expect(screen.queryByLabelText("判断依据")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("计划开始")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("固定开始时间（可留空）")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("预计投入（小时）")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("执行状态")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "预览变更" }));
    await waitFor(() => expect(onPreview).toHaveBeenCalledWith("新增文件夹", [expect.objectContaining({ entity: "node", data: expect.objectContaining({ title: "雅思", node_type: "container", planned_start: null, estimate_minutes: null }) })]));
  });
  it("creates notes with title and content but no execution fields", async () => {
    const user = userEvent.setup(); const onPreview = vi.fn(async () => undefined);
    render(<PlanEditor target={{ kind: "node", projectId: "p", parentId: "folder", note: true }} snapshot={base} today="2026-10-19" busy={false} onClose={vi.fn()} onPreview={onPreview} />);
    await user.type(screen.getByLabelText("笔记标题"), "Proposal papers");
    await user.type(screen.getByLabelText("笔记内容"), "Three papers to review");
    expect(screen.queryByLabelText("判断依据")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("计划开始")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("固定开始时间（可留空）")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("预计投入（小时）")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("执行状态")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "预览变更" }));
    await waitFor(() => expect(onPreview).toHaveBeenCalledWith("新增笔记", [expect.objectContaining({ entity: "node", data: expect.objectContaining({ title: "Proposal papers", description: "Three papers to review", parent_id: "folder", node_type: "task" }) })]));
  });
  it("preserves unknown weekly capacity and uses the week as operation id, not a forbidden field", async () => {
    const user = userEvent.setup(); const onPreview = vi.fn(async () => undefined);
    render(<PlanEditor target={{ kind: "budget" }} snapshot={base} today="2026-10-19" busy={false} onClose={vi.fn()} onPreview={onPreview} />);
    await user.click(screen.getByRole("button", { name: "预览变更" }));
    await waitFor(() => expect(onPreview).toHaveBeenCalledWith("新增本周容量", [{ entity: "budget", action: "upsert", id: "2026-10-19", data: { capacity_minutes: null, note: "" } }]));
  });
  it("appends evidence without client-supplied timestamps or automatic acceptance", async () => {
    const user = userEvent.setup(); const onPreview = vi.fn(async () => undefined);
    render(<PlanEditor target={{ kind: "evidence", node: { id: "n", title: "合成行动" } as PlanNode }} snapshot={base} today="2026-10-19" busy={false} onClose={vi.fn()} onPreview={onPreview} />);
    await user.type(screen.getByLabelText("实际结果 / 说明"), "合成证据说明"); await user.click(screen.getByRole("button", { name: "预览变更" }));
    await waitFor(() => expect(onPreview).toHaveBeenCalledWith("新增追加执行证据", [expect.objectContaining({ entity: "evidence", action: "append", data: { node_id: "n", schedule_id: null, locator: "", note: "合成证据说明", source: "manual", verification: "pending" } })]));
  });
  it("reuses the same node/week commitment instead of violating unique constraints", async () => {
    const user = userEvent.setup(); const onPreview = vi.fn(async () => undefined);
    const snapshot = { ...base, commitments: [{ id: "existing", node_id: "n", week_start: "2026-10-19", planned_minutes: 60, status: "proposed" as const }] };
    render(<PlanEditor target={{ kind: "commitment", node: { id: "n", title: "合成行动", estimate_minutes: null } as PlanNode }} snapshot={snapshot} today="2026-10-19" busy={false} onClose={vi.fn()} onPreview={onPreview} />);
    await user.click(screen.getByRole("button", { name: "预览变更" }));
    await waitFor(() => expect(onPreview).toHaveBeenCalledWith("新增本周承诺", [expect.objectContaining({ id: "existing", data: expect.objectContaining({ planned_minutes: null }) })]));
  });
});
