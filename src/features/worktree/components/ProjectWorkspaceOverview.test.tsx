import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Project } from "../../projects/domain";
import { ProjectWorkspaceOverview } from "./ProjectWorkspaceOverview";
import { I18nProvider, useI18n } from "../../../shared/i18n";

const projects = [
  { id: "a", name: "编译器练习", description: "词法分析与语法树", status: "active", currentProgress: 37, customColor: "#356aea", projectType: "long_term", nextScheduleDate: "2026-10-25", nextTargetProgress: 50 },
  { id: "b", name: "摄影集", description: "街头影像", status: "paused", currentProgress: 70, customColor: "#238563", projectType: "long_term" }
] as Project[];
const folders: Parameters<typeof ProjectWorkspaceOverview>[0]["folders"] = { folders: [{ id: "f", name: "作品", description: "", memberCount: 1, totalProgress: 70, viewportX: 0, viewportY: 0, zoom: 1, settings: {}, createdAt: "", updatedAt: "" }], projectFolderIds: { b: "f" } };
afterEach(() => localStorage.removeItem("scheduleos.locale"));
function setup(extra: Partial<Parameters<typeof ProjectWorkspaceOverview>[0]> = {}) {
  const props = { projects, folders, loading: false, onSelect: vi.fn(), onSelectFolder: vi.fn(), onCreate: vi.fn(), onCreateFolder: vi.fn(), onRetry: vi.fn(), ...extra };
  render(<ProjectWorkspaceOverview {...props} />);
  return props;
}
describe("project workspace overview", () => {
  it("opens an explicitly chosen project, not an arbitrary first item", async () => {
    const props = setup();
    expect(props.onSelect).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "打开 编译器练习" }));
    expect(props.onSelect).toHaveBeenCalledWith("a");
    expect(screen.getByText("2026-10-25")).toBeInTheDocument();
    expect(screen.getByRole("progressbar", { name: "编译器练习 的实际进度" })).toHaveAttribute("aria-valuenow", "37");
  });
  it("filters projects by description and folder, with a resettable empty state", async () => {
    setup();
    const user = userEvent.setup();
    await user.type(screen.getByRole("searchbox", { name: "搜索项目空间" }), "作品");
    expect(screen.getByRole("button", { name: "打开 摄影集" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "打开 编译器练习" })).not.toBeInTheDocument();
    await user.clear(screen.getByRole("searchbox"));
    await user.type(screen.getByRole("searchbox"), "不存在");
    expect(screen.getByText("没有找到匹配的项目")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "清除筛选" }));
    expect(screen.getByRole("button", { name: "打开 编译器练习" })).toBeInTheDocument();
  });
  it("provides creation and recoverable loading errors", async () => {
    const props = setup({ projects: [], error: "读取失败" });
    expect(screen.getByRole("alert")).toHaveTextContent("读取失败");
    await userEvent.click(screen.getByRole("button", { name: "重新读取" }));
    expect(props.onRetry).toHaveBeenCalledOnce();
    await userEvent.click(screen.getByRole("button", { name: "新建项目" }));
    expect(props.onCreate).toHaveBeenCalledOnce();
  });
  it("switches interface language without losing a filter or translating project data", async () => {
    localStorage.setItem("scheduleos.locale", "zh-CN");
    function LanguageSwitch() {
      const { setLocale } = useI18n();
      return <button onClick={() => setLocale("en")}>Switch language</button>;
    }
    const user = userEvent.setup();
    render(<I18nProvider><LanguageSwitch /><ProjectWorkspaceOverview projects={projects} folders={folders} loading={false} onSelect={vi.fn()} onSelectFolder={vi.fn()} onCreate={vi.fn()} onCreateFolder={vi.fn()} /></I18nProvider>);
    await user.type(screen.getByRole("searchbox", { name: "搜索项目空间" }), "编译器");
    await user.click(screen.getByRole("button", { name: "Switch language" }));
    expect(screen.getByRole("heading", { name: "Project workspace" })).toBeInTheDocument();
    expect(screen.getByRole("searchbox", { name: "Search project workspace" })).toHaveValue("编译器");
    expect(screen.getByRole("button", { name: "Open 编译器练习" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Open 摄影集" })).not.toBeInTheDocument();
  });
});
