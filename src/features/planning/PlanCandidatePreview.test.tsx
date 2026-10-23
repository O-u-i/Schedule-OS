import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { I18nProvider } from "../../shared/i18n";
import { planService } from "./planService";
import { PlanCandidatePreview } from "./PlanCandidatePreview";
import type { PackagePreview, PlanNode, PlanSnapshot } from "./types";
vi.mock("./planService", () => ({ planService: { read: vi.fn(), apply: vi.fn(), previewFile: vi.fn(), exportSnapshot: vi.fn(), configureExchange: vi.fn() } }));
beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date(2026,9,19,12)); vi.clearAllMocks(); });
afterEach(() => { vi.useRealTimers(); localStorage.clear(); });
const snapshot: PlanSnapshot = { master_id: "synthetic-master", revision: 4, exported_at: "2026-10-19", exchange_directory: null, snapshot_stale: false, goals: [], projects: [], nodes: [], commitments: [], budgets: [], constraints: [], evidence: [] };
const node = (id: string, parent_id: string | null, title: string): PlanNode => ({ id, parent_id, title, project_id: "p", tree_id: "t", description: "保留原文下一步", status: "not_started", node_type: "task", planned_start: null, planned_end: null, deadline: null, estimate_minutes: 30, acceptance_criteria: "保留验收原文", scheduled_date: null, include_in_progress: 1 });
const candidate: PlanSnapshot = { ...snapshot, revision: 7, projects: [{ id: "p", name: "合成候选项目", description: "不翻译内容", goal_id: null, status: "active", archived_at: null, custom_color: "#000", current_progress: 89 }], nodes: [node("n", null, "只读候选行动")] };
const preview = (changes: Record<string, unknown> = {}): PackagePreview => ({ preview_token: "synthetic", package_id: "p", summary: "合成候选", master_id: snapshot.master_id, base_revision: 4, current_revision: 4, already_applied: false, changes: [], risks: [], requires_confirmation: true, candidate_snapshot: candidate, ...changes } as PackagePreview);
describe("read-only candidate plan", () => {
  it("keeps full details collapsed and presents basis, next step and dates without execution states", () => {
    const content = { ...candidate, nodes: [{ ...candidate.nodes[0], description: "AI生成、待本人审核的初次导入候选；不是已采用或已完成。下一步保留。" }] };
    render(<PlanCandidatePreview preview={preview({ candidate_snapshot: content })} snapshot={snapshot} />);
    const outline = screen.getByText("完整候选计划").closest("details")!;
    expect(outline).not.toHaveAttribute("open");
    expect(screen.getByText("判断依据")).toBeInTheDocument();
    expect(screen.getByText("下一步")).toBeInTheDocument();
    expect(screen.getByText("计划区间")).toBeInTheDocument();
    expect(screen.queryByText("验收条件")).not.toBeInTheDocument();
    expect(screen.queryByText("未开始")).not.toBeInTheDocument();
    expect(screen.getByText("下一步保留。")).toBeInTheDocument();
    expect(screen.queryByText(/AI生成/)).not.toBeInTheDocument();
  });
  it("shows preserved legacy warnings without declaring candidate capacity verified", () => {
    const content = { ...candidate, nodes: [{ ...node("bad", null, "保留的旧行动"), metadata_warning: "unreadable" }], budgets: [{ week_start: "2026-10-19", capacity_minutes: 600, note: "" }] };
    render(<PlanCandidatePreview preview={preview({ candidate_snapshot: content })} snapshot={snapshot} />);
    expect(screen.getByText("保留的旧行动")).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("行动元数据需要核对");
    expect(screen.getByText("容量未核验")).toBeInTheDocument();
  });
  it("shows the simulated hierarchy without adoption or editing controls", () => {
    render(<PlanCandidatePreview preview={preview()} snapshot={snapshot} />);
    expect(screen.getByText("合成候选项目")).toBeInTheDocument();
    expect(screen.getByText("只读候选行动")).toBeInTheDocument();
    expect(screen.getByText("保留原文下一步")).toBeInTheDocument();
    expect(screen.getByText("保留验收原文")).toBeInTheDocument();
    expect(screen.queryByText(/尚未采用/)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /采用|编辑|导出/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("progressbar")).not.toBeInTheDocument();
    expect(screen.queryByText(/89%/)).not.toBeInTheDocument();
  });
  it.each([
    ["missing candidate", { candidate_snapshot: undefined }],
    ["different preview master", { master_id: "other" }],
    ["different candidate master", { candidate_snapshot: { ...candidate, master_id: "other" } }],
    ["stale base", { base_revision: 3 }],
    ["changed current", { current_revision: 5 }],
    ["older candidate", { candidate_snapshot: { ...candidate, revision: 3 } }],
    ["missing array", { candidate_snapshot: { ...candidate, evidence: undefined } }],
    ["invalid array item", { candidate_snapshot: { ...candidate, nodes: [null] } }],
    ["already adopted", { already_applied: true }]
  ])("falls back safely for %s", (_reason, change) => {
    render(<PlanCandidatePreview preview={preview(change)} snapshot={snapshot} />);
    expect(screen.getByText("暂不能展示候选计划")).toBeInTheDocument();
    expect(screen.queryByText("合成候选项目")).not.toBeInTheDocument();
    expect(screen.queryByRole("tab")).not.toBeInTheDocument();
  });
  it("rejects a current snapshot changed after preview", () => {
    render(<PlanCandidatePreview preview={preview()} snapshot={{...snapshot,revision:5}} />);
    expect(screen.getByText("暂不能展示候选计划")).toBeInTheDocument();
  });
  it("keeps out-of-window parents and action children visible and terminates cycles", () => {
    const content={...candidate,goals:[{id:"g",parent_id:null,title:"方向原文",description:"方向描述原文",success_criteria:"成果验收原文",planned_start:null,planned_end:null,hard_deadline:null,priority:"normal" as const,status:"draft" as const}],projects:[{...candidate.projects[0],goal_id:"g"}],nodes:[
      {...node("group",null,"远期父分组"),node_type:"container",planned_start:"2035-01-01",planned_end:"2035-01-02"},
      node("a","group","窗口内行动"),node("child","a","行动之下的子行动"),
      node("x","y","循环甲"),node("y","x","循环乙")]};
    render(<PlanCandidatePreview preview={preview({candidate_snapshot:content})} snapshot={snapshot} />);
    for(const value of ["方向描述原文","成果验收原文","远期父分组","窗口内行动","行动之下的子行动","循环甲","循环乙"]) expect(screen.getAllByText(value)).toHaveLength(1);
  });
  it("uses all five rolling windows and supports arrow/Home/End tab navigation without services", () => {
    const near={...node("near",null,"本周行动"),planned_start:"2026-10-20",planned_end:"2026-10-20"};
    const far={...node("far",null,"三年内行动"),planned_start:"2028-01-01",planned_end:"2028-01-01"};
    render(<PlanCandidatePreview preview={preview({candidate_snapshot:{...candidate,nodes:[near,far]}})} snapshot={snapshot} />);
    const tabs=screen.getAllByRole("tab"); expect(tabs).toHaveLength(5);
    expect(screen.getByText("本周行动")).toBeInTheDocument(); expect(screen.queryByText("三年内行动")).not.toBeInTheDocument();
    const ends=["2026-10-25","2026-11-18","2027-01-18","2027-10-18","2029-10-18"];
    tabs.forEach((tab,index)=>{fireEvent.click(tab); expect(tab).toHaveAttribute("aria-selected","true"); expect(screen.getByRole("tabpanel")).toHaveTextContent(ends[index]);});
    expect(screen.getByText("三年内行动")).toBeInTheDocument();
    fireEvent.keyDown(tabs[4],{key:"Home"}); expect(tabs[0]).toHaveFocus();
    fireEvent.keyDown(tabs[0],{key:"ArrowRight"}); expect(tabs[1]).toHaveFocus();
    fireEvent.keyDown(tabs[1],{key:"End"}); expect(tabs[4]).toHaveFocus();
    Object.values(planService).forEach(service=>expect(service).not.toHaveBeenCalled());
  });
  it.each(["zh-CN","en"])("localizes interface only and preserves original content in %s", locale=>{
    localStorage.setItem("scheduleos.locale",locale);
    render(<I18nProvider><PlanCandidatePreview preview={preview()} snapshot={snapshot} /></I18nProvider>);
    expect(screen.getByRole("region",{name:locale==="en"?"Read-only candidate plan":"候选计划只读预览"})).toBeInTheDocument();
    expect(screen.getByRole("tab",{name:locale==="en"?"3 years":"3 年"})).toBeInTheDocument();
    expect(screen.getByText("保留原文下一步")).toBeInTheDocument();
    expect(screen.getByText("保留验收原文")).toBeInTheDocument();
  });
  it("computes a known simulated budget without counting proposals as adopted",()=>{
    const content={...candidate,budgets:[{week_start:"2026-10-19",capacity_minutes:600,note:"预算原文"}],commitments:[{id:"adopted",node_id:"n",week_start:"2026-10-19",planned_minutes:120,status:"adopted" as const},{id:"proposed",node_id:"n",week_start:"2026-10-19",planned_minutes:900,status:"proposed" as const}],constraints:[{id:"c",title:"固定原文",day_of_week:1,start_minute:540,end_minute:600,start_date:null,end_date:null,status:"active" as const}]};
    render(<PlanCandidatePreview preview={preview({candidate_snapshot:content})} snapshot={snapshot}/>);
    expect(screen.getByText("模拟剩余 7 小时")).toBeInTheDocument();
    expect(screen.queryByText("容量未核验")).not.toBeInTheDocument();
    expect(within(screen.getByText("待审提议（不计承诺）").parentElement!).getByText("15 小时")).toBeInTheDocument();
    expect(screen.getByText("星期一 09:00–10:00")).toBeInTheDocument();
  });
  it("does not invent capacity or treat missing adopted estimates as zero",()=>{
    const content={...candidate,budgets:[{week_start:"2026-10-19",capacity_minutes:600,note:""}],commitments:[{id:"a",node_id:"n",week_start:"2026-10-19",planned_minutes:null,status:"adopted" as const}]};
    render(<PlanCandidatePreview preview={preview({candidate_snapshot:content})} snapshot={snapshot}/>);
    expect(screen.getByText("容量未核验")).toBeInTheDocument();
  });
  it("omits execution statuses and localizes fixed labels while preserving user text",()=>{
    localStorage.setItem("scheduleos.locale","en");
    const content={...candidate,goals:[{id:"g",parent_id:null,title:"中文目标原文",description:"中文方向原文",success_criteria:"中文验收原文",planned_start:null,planned_end:null,hard_deadline:null,priority:"normal" as const,status:"paused" as const}],nodes:[{...node("n",null,"中文行动原文"),status:"blocked" as const},{...node("skip",null,"跳过原文"),status:"skipped" as const}]};
    const {container}=render(<I18nProvider><PlanCandidatePreview preview={preview({candidate_snapshot:content})} snapshot={snapshot}/></I18nProvider>);
    expect(screen.queryByText("Blocked")).not.toBeInTheDocument(); expect(screen.queryByText("Skipped")).not.toBeInTheDocument();
    expect(screen.getByText("Goal")).toBeInTheDocument(); expect(screen.getByText("中文目标原文")).toBeInTheDocument();
    const fixedLabels=Array.from(container.querySelectorAll("dt,.candidate-tabs button,.candidate-preview__header,.candidate-muted,summary > span"),element=>element.textContent).join(" ");
    expect(fixedLabels).not.toMatch(/[\u3400-\u9fff]/);
  });
});
