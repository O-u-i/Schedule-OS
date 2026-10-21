import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { NodeDetailPanel } from "./NodeDetailPanel";
import type { Project } from "../../projects/domain";
import type { WorkNode } from "../types";
vi.mock("../workTreeService", () => ({ workTreeService: { statusLabel: (value: string) => value } }));
describe("legacy node editor planning container safety", () => {
  it("preserves grouping semantics and does not expose scheduling or progress inclusion", async () => {
    const user = userEvent.setup(); const onSave = vi.fn(async () => undefined);
    render(<NodeDetailPanel project={{ projectType: "long_term", recurrenceTrackingMode: "node" } as Project} node={{ id: "group", title: "合成分组", description: "", status: "not_started", weight: 1, includeInProgress: true, isOptional: false, nodeType: "container", positionX: 0, positionY: 0, width: 200, height: 100, deadline: null } as WorkNode} busy={false} onSave={onSave} onDelete={vi.fn()} onDuplicate={vi.fn()} onSchedule={vi.fn()} onProgressMode={vi.fn()} onEditProject={vi.fn()} onArchive={vi.fn()} onReset={vi.fn()} />);
    expect(screen.queryByRole("checkbox", { name: "计入项目进度" })).not.toBeInTheDocument();
    expect(screen.queryByText("安排到日历")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "保存节点" }));
    await waitFor(() => expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ nodeType: "container", includeInProgress: false })));
  });
});

const editableNode = { id: "draft-node", title: "原始标题", description: "", status: "not_started", weight: 1, includeInProgress: true, isOptional: false, nodeType: "task", positionX: 0, positionY: 0, width: 200, height: 100, deadline: null } as WorkNode;
const editorProps = () => ({project: { name:"合成项目", projectType:"long_term", recurrenceTrackingMode:"node", currentProgress:0 } as Project, node:editableNode, busy:false, onSave:vi.fn(async()=>undefined), onDelete:vi.fn(), onDuplicate:vi.fn(), onSchedule:vi.fn(), onProgressMode:vi.fn(), onEditProject:vi.fn(), onArchive:vi.fn(), onReset:vi.fn()});
describe("node inspector draft integrity", () => {
  it("keeps unsaved text across geometry refresh and saves the latest geometry", async () => {
    const user=userEvent.setup(), props=editorProps();
    const {rerender}=render(<NodeDetailPanel {...props} />);
    await user.clear(screen.getByRole("textbox",{name:"标题"}));
    await user.type(screen.getByRole("textbox",{name:"标题"}),"未保存草稿");
    rerender(<NodeDetailPanel {...props} node={{...editableNode,positionX:80}} />);
    expect(screen.getByRole("textbox",{name:"标题"})).toHaveValue("未保存草稿");
    await user.click(screen.getByRole("button",{name:"保存节点"}));
    await waitFor(()=>expect(props.onSave).toHaveBeenCalledWith(expect.objectContaining({title:"未保存草稿",positionX:80})));
  });
  it("does not silently overwrite an externally edited node", async () => {
    const user=userEvent.setup(), props=editorProps();
    const {rerender}=render(<NodeDetailPanel {...props} />);
    await user.type(screen.getByRole("textbox",{name:"描述"}),"我的草稿");
    rerender(<NodeDetailPanel {...props} node={{...editableNode,title:"另一个窗口修改"}} />);
    expect(screen.getByRole("textbox",{name:"描述"})).toHaveValue("我的草稿");
    expect(screen.getByRole("button",{name:"保存节点"})).toBeDisabled();
    expect(screen.getByRole("button",{name:"读取最新内容"})).toBeInTheDocument();
  });
  it("keeps the draft and reports a rejected save", async () => {
    const user=userEvent.setup(), props=editorProps();
    props.onSave.mockRejectedValueOnce(new Error("合成保存失败"));
    render(<NodeDetailPanel {...props} />);
    await user.type(screen.getByRole("textbox",{name:"描述"}),"保留内容");
    await user.click(screen.getByRole("button",{name:"保存节点"}));
    await waitFor(()=>expect(screen.getByRole("alert")).toHaveTextContent("合成保存失败"));
    expect(screen.getByRole("textbox",{name:"描述"})).toHaveValue("保留内容");
  });
});
