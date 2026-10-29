import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ReferencePage } from "./ReferencePage";
import { referenceService } from "./referenceService";
import type { ReferenceOutlineDocument, ReferenceSchedulePackage } from "./types";

vi.mock("./referenceService", () => ({ referenceService: { read: vi.fn(), refresh: vi.fn(), chooseAndBind: vi.fn(), readSchedule: vi.fn() } }));

const outline: ReferenceOutlineDocument = {
  version: "new", generated_at: "2026-10-29T00:00:00Z", themes: [{
    id: "study", title: "Study", color: "#347a6a", outcome: "Graduate", time: "2027", description: "", content: "", archived: false,
    projects: [{ id: "course", title: "Coursework", outcome: "Finish modules", time: "2026", description: "", content: "", archived: false,
      stages: [{ id: "assignments", title: "Assignments", outcome: "Draft ready", time: "November", description: "Check requirements", content: "", archived: false, actions: ["Read the brief"] }] }]
  }, {
    id: "history", title: "Historic theme", color: null, outcome: "", time: "", description: "", content: "", archived: true, projects: []
  }]
};
const empty = { document: outline, schedule: null, error: null, source_id: "a".repeat(64) };
function setup(path: string) {
  return render(<MemoryRouter initialEntries={[path]}><Routes>
    <Route path="/plan" element={<ReferencePage view="outline" />} />
    <Route path="/plan/:themeId" element={<ReferencePage view="outline" />} />
    <Route path="/timeline" element={<ReferencePage view="timeline" />} />
    <Route path="/" element={<ReferencePage view="focus" />} />
  </Routes></MemoryRouter>);
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  vi.clearAllMocks();
  vi.mocked(referenceService.read).mockResolvedValue(empty);
  vi.mocked(referenceService.refresh).mockResolvedValue(empty);
  vi.mocked(referenceService.readSchedule).mockResolvedValue({ document: null, schedule: null, error: null, source_id: "a".repeat(64) });
});

describe("read-only reference views", () => {
  it("shows topic cards and opens their stages without writing actual progress", async () => {
    const user = userEvent.setup();
    setup("/plan");
    expect(await screen.findByText("Graduate")).toBeVisible();
    expect(screen.getByText("Coursework")).toBeVisible();
    expect(screen.queryByText("Historic theme")).not.toBeInTheDocument();
    await user.click(screen.getByRole("link", { name: /Study/ }));
    expect(await screen.findByRole("heading", { name: "Study" })).toBeVisible();
    expect(screen.getByText("Draft ready")).toBeVisible();
    expect(screen.getByText("Read the brief").closest("[aria-hidden]")).toHaveAttribute("aria-hidden", "true");
    await user.click(screen.getByRole("button", { name: "Assignments" }));
    expect(screen.getByText("Read the brief")).toBeVisible();
    expect(screen.queryByRole("checkbox", { name: "Read the brief" })).not.toBeInTheDocument();
    expect(referenceService.read).toHaveBeenCalled();
  });

  it("keeps search and archive filter after returning from a theme", async () => {
    const user = userEvent.setup();
    setup("/plan");
    await screen.findByText("Graduate");
    await user.click(screen.getByRole("checkbox", { name: "显示归档" }));
    fireEvent.change(screen.getByRole("searchbox", { name: "搜索大纲" }), { target: { value: "Historic" } });
    await user.click(screen.getByRole("link", { name: /Historic theme/ }));
    await screen.findByRole("heading", { name: "Historic theme" });
    await user.click(screen.getByRole("link", { name: "返回目标大纲" }));
    expect(await screen.findByRole("searchbox", { name: "搜索大纲" })).toHaveValue("Historic");
    expect(screen.getByRole("checkbox", { name: "显示归档" })).toBeChecked();
  });

  it("shows old package titles and warns when the current outline changed", async () => {
    const oldOutline = structuredClone(outline);
    oldOutline.version = "old";
    oldOutline.themes[0].projects[0].stages[0].title = "Old phase";
    const schedule: ReferenceSchedulePackage = { version: 1, outline_version: "old", generated_at: "2026-10-28T00:00:00Z", outline: oldOutline, items: [{ id: "i", theme_id: "study", project_id: "course", stage_id: "assignments", start: "2026-11-01", end: null }], focus: ["i"] };
    vi.mocked(referenceService.readSchedule).mockResolvedValue({ document: null, schedule, error: null, source_id: "a".repeat(64) });
    setup("/timeline");
    expect(await screen.findByText("排期尚未对齐新大纲")).toBeVisible();
    expect(screen.getByText("Old phase")).toBeVisible();
    expect(screen.queryByText("Assignments")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /修改|打卡|归档|改期/ })).not.toBeInTheDocument();
  });

  it("groups timeline items by their package date and keeps the original range", async () => {
    const schedule: ReferenceSchedulePackage = { version: 1, outline_version: "new", generated_at: "2026-10-29T00:00:00Z", outline, items: [
      { id: "i1", theme_id: "study", project_id: "course", stage_id: "assignments", start: "2026-11-01", end: "2026-11-04" },
      { id: "i2", theme_id: "study", project_id: "course", stage_id: "assignments", start: "2026-12-01", end: null }
    ], focus: ["i2"] };
    vi.mocked(referenceService.readSchedule).mockResolvedValue({ document: null, schedule, error: null, source_id: "a".repeat(64) });
    setup("/timeline");
    expect(await screen.findByRole("heading", { name: "2026-11-01" })).toBeVisible();
    expect(screen.getByRole("heading", { name: "2026-12-01" })).toBeVisible();
    expect(document.querySelectorAll(".reference-timeline-group")).toHaveLength(2);
    expect(screen.getByText("2026-11-01 – 2026-11-04")).toBeVisible();
  });

  it("keeps the cached outline visible when refresh reports an error", async () => {
    const user = userEvent.setup();
    vi.mocked(referenceService.refresh).mockResolvedValue({ ...empty, error: "笔记无法读取" });
    setup("/plan");
    await screen.findByText("Graduate");
    await user.click(screen.getByRole("button", { name: "刷新" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("笔记无法读取");
    expect(screen.getByText("Graduate")).toBeVisible();
  });

  it("finds matching stage text and opens it without surfacing archived-only matches", async () => {
    const user = userEvent.setup();
    const source = structuredClone(outline);
    source.themes[0].projects[0].stages.push({ id: "old", title: "Historic milestone", outcome: "", time: "", description: "", content: "", archived: true, actions: [] });
    vi.mocked(referenceService.read).mockResolvedValue({ ...empty, document: source });
    setup("/plan");
    await screen.findByText("Graduate");
    const search = screen.getByRole("searchbox", { name: "搜索大纲" });
    await user.type(search, "Historic milestone");
    expect(screen.queryByText("Study")).not.toBeInTheDocument();
    await user.clear(search);
    await user.type(search, "Read the brief");
    await user.click(screen.getByRole("link", { name: /Study/ }));
    expect(await screen.findByRole("button", { name: "Assignments" })).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText("Read the brief")).toBeVisible();
  });

  it("renders Markdown without loading images, exposing links, or executing HTML", async () => {
    const user = userEvent.setup();
    const source = structuredClone(outline);
    source.themes[0].projects[0].stages[0].content = "| Item | Value |\n| --- | --- |\n| Target | Ready |\n\n[Source](https://example.test)\n\n![secret](https://example.test/a.png)\n\n<img src=x onerror=alert(1)>";
    vi.mocked(referenceService.read).mockResolvedValue({ ...empty, document: source });
    setup("/plan/study");
    await user.click(await screen.findByRole("button", { name: "Assignments" }));
    expect(screen.getByRole("table")).toHaveTextContent("Target");
    expect(screen.getByText(/Source/)).toBeVisible();
    expect(screen.queryByRole("link", { name: /Source/ })).not.toBeInTheDocument();
    expect(document.querySelector("img")).not.toBeInTheDocument();
  });

  it("retains a cached schedule when package refresh returns an error", async () => {
    const cached: ReferenceSchedulePackage = { version: 1, outline_version: "new", generated_at: "2026-10-29T00:00:00Z", outline, items: [{ id: "i", theme_id: "study", project_id: "course", stage_id: "assignments", start: "2026-11-01", end: "2026-11-04" }], focus: ["i"] };
    vi.mocked(referenceService.readSchedule).mockResolvedValue({ document: null, schedule: cached, error: "排期文件损坏", source_id: "a".repeat(64) });
    setup("/");
    expect(await screen.findByRole("alert")).toHaveTextContent("排期文件损坏");
    expect(screen.getByText("Assignments")).toBeVisible();
    expect(screen.getByText("2026-11-01 – 2026-11-04")).toBeVisible();
    expect(screen.queryByRole("button", { name: /打卡|归档|改期/ })).not.toBeInTheDocument();
  });

  it("offers source selection from the default upcoming page when no outline is bound", async () => {
    vi.mocked(referenceService.read).mockResolvedValue({ document: null, schedule: null, error: null, source_id: null });
    setup("/");
    expect(await screen.findByText("尚未选择大纲")).toBeVisible();
    expect(screen.getByRole("button", { name: "选择大纲" })).toBeVisible();
    expect(screen.queryByText("暂无参考排期")).not.toBeInTheDocument();
  });

  it("distinguishes a missing schedule from an empty schedule", async () => {
    const { unmount } = setup("/timeline");
    expect(await screen.findByText("暂无参考排期")).toBeVisible();
    unmount();
    const schedule: ReferenceSchedulePackage = { version: 1, outline_version: "new", generated_at: "2026-10-29T00:00:00Z", outline, items: [], focus: [] };
    vi.mocked(referenceService.readSchedule).mockResolvedValue({ document: null, schedule, error: null, source_id: "a".repeat(64) });
    setup("/timeline");
    expect(await screen.findByText("暂无排期阶段")).toBeVisible();
    expect(screen.getByRole("link", { name: "查看目标大纲" })).toHaveAttribute("href", "/plan");
  });

  it("does not substitute outline dates for undated schedule items", async () => {
    const schedule: ReferenceSchedulePackage = { version: 1, outline_version: "new", generated_at: "2026-10-29T00:00:00Z", outline, items: [{ id: "i", theme_id: "study", project_id: "course", stage_id: "assignments", start: null, end: null }], focus: [] };
    vi.mocked(referenceService.readSchedule).mockResolvedValue({ document: null, schedule, error: null, source_id: "a".repeat(64) });
    setup("/timeline");
    expect(await screen.findByRole("heading", { name: "时间未定" })).toBeVisible();
    expect(screen.queryByText("November")).not.toBeInTheDocument();
  });

  it("keeps the focus view empty without explicit focus and links to the outline", async () => {
    const schedule: ReferenceSchedulePackage = { version: 1, outline_version: "new", generated_at: "2026-10-29T00:00:00Z", outline, items: [{ id: "i", theme_id: "study", project_id: "course", stage_id: "assignments", start: "2026-11-01", end: null }], focus: [] };
    vi.mocked(referenceService.readSchedule).mockResolvedValue({ document: null, schedule, error: null, source_id: "a".repeat(64) });
    setup("/");
    expect(await screen.findByText("暂无近期重点")).toBeVisible();
    expect(screen.queryByText("Assignments")).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "查看目标大纲" })).toHaveAttribute("href", "/plan");
  });

  it("keeps phase outcomes and dates near their hierarchy and hides source/review tools by default", async () => {
    const user = userEvent.setup();
    const source = structuredClone(outline);
    source.themes[0].projects[0].stages[0].content = "**成果：** Draft ready\n\n**时间：** November\n\nReviewer notes and source details.\n\n- Read the brief";
    vi.mocked(referenceService.read).mockResolvedValue({ ...empty, document: source });
    setup("/plan/study");
    expect(await screen.findByRole("heading", { name: "Coursework", level: 2 })).toBeVisible();
    const stage = await screen.findByRole("heading", { name: "Assignments", level: 3 });
    const row = stage.closest("[data-stage-id]") as HTMLElement;
    const summary = row.querySelector(".reference-stage__main") as HTMLElement;
    expect(within(summary).getByText("Draft ready")).toBeVisible();
    expect(within(summary).getByText("November")).toBeVisible();
    expect(within(row).getByText("Reviewer notes and source details.").closest("[aria-hidden]")).toHaveAttribute("aria-hidden", "true");
    const more = within(row).getByRole("button", { name: "Assignments 更多操作" });
    expect(more).toHaveAttribute("aria-expanded", "false");
    await user.click(more);
    await user.click(within(row).getByRole("button", { name: "说明与来源" }));
    expect(within(row.querySelector(".reference-auxiliary") as HTMLElement).getByText("Reviewer notes and source details.")).toBeVisible();
    await user.click(more);
    await user.click(within(row).getByRole("button", { name: "审阅标记" }));
    expect(within(row).getByRole("combobox", { name: "Assignments 审阅状态" })).toBeVisible();
    await user.click(within(row).getByRole("button", { name: "Assignments" }));
    expect(within(row).getAllByText("Read the brief")).toHaveLength(1);
    expect(within(row).getByText("Reviewer notes and source details.")).toBeVisible();
  });

  it("closes the actions group on Escape and returns focus to its trigger", async () => {
    const user = userEvent.setup();
    setup("/plan/study");
    const more = await screen.findByRole("button", { name: "Study 更多操作" });
    await user.click(more);
    await user.tab();
    await user.keyboard("{Escape}");
    expect(more).toHaveAttribute("aria-expanded", "false");
    expect(more).toHaveFocus();
  });

  it("keeps review marks separate when two outline sources share an ID", async () => {
    const user = userEvent.setup();
    vi.mocked(referenceService.chooseAndBind).mockResolvedValue({ ...empty, source_id: "b".repeat(64) });
    setup("/plan/study");
    await user.click(await screen.findByRole("button", { name: "Study 更多操作" }));
    await user.click(screen.getByRole("button", { name: "审阅标记" }));
    await user.selectOptions(screen.getByRole("combobox", { name: "Study 审阅状态" }), "reviewed");
    await user.click(screen.getByRole("link", { name: "返回目标大纲" }));
    await user.click(await screen.findByRole("button", { name: "更换大纲" }));
    await user.click(await screen.findByRole("link", { name: /Study/ }));
    await user.click(await screen.findByRole("button", { name: "Study 更多操作" }));
    await user.click(screen.getByRole("button", { name: "审阅标记" }));
    expect(screen.getByRole("combobox", { name: "Study 审阅状态" })).toHaveValue("unseen");
    expect(JSON.parse(localStorage.getItem(`scheduleos.reference-marks.v1.${"a".repeat(64)}`) ?? "{}")["theme:study"].review).toBe("reviewed");
  });
});
