import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { ComponentProps, ReactNode } from "react";
import type { WorkNode } from "../types";
import { WorkTreeCanvas } from "./WorkTreeCanvas";
import { WorkNodeCard } from "./WorkNodeCard";
import { FolderProjectNode } from "./FolderProjectNode";
import type { FolderMemberNode } from "../types";
import { FolderTreeCanvas } from "./FolderTreeCanvas";
import { I18nProvider, useI18n } from "../../../shared/i18n";

vi.mock("../workTreeService", () => ({ workTreeService: { statusLabel: () => "未开始" } }));
vi.mock("@xyflow/react", () => ({
  applyNodeChanges: (_: unknown, nodes: unknown) => nodes,
  Background: () => null, BackgroundVariant: { Dots: "dots" },
  Panel: ({ children, ...attrs }: React.HTMLAttributes<HTMLDivElement>) => <div {...attrs}>{children}</div>, MarkerType: { ArrowClosed: "arrow" },
  MiniMap: () => <div aria-label="画布缩略图" />,
  Handle: () => null, NodeResizer: () => null, Position: { Left: "left", Right: "right" },
  useReactFlow: () => ({ fitView: vi.fn(), zoomIn: vi.fn(), zoomOut: vi.fn(), getViewport: () => ({ x: 0, y: 0, zoom: 1 }), setViewport: vi.fn(), screenToFlowPosition: (point: unknown) => point }),
  ReactFlow: ({ children, onNodeContextMenu, onNodeClick, onPaneClick, zoomOnDoubleClick, nodesDraggable }: {
    children: ReactNode; onNodeContextMenu: (event: unknown, node: { id: string }) => void;
    onNodeClick: (event: unknown, node: { id: string }) => void;
    onPaneClick: () => void; zoomOnDoubleClick: boolean; nodesDraggable: boolean;
  }) => <div>
    <div className="react-flow__pane" data-testid="pane" onClick={onPaneClick} data-double-zoom={String(zoomOnDoubleClick)} data-draggable={String(nodesDraggable)} />
    <button onClick={(event) => onNodeClick(event, { id: "node" })} onContextMenu={(event) => onNodeContextMenu(event, { id: "node" })}>合成行动</button>
    {children}
  </div>
}));

function props(): ComponentProps<typeof WorkTreeCanvas> {
  return {
    initialViewport: { x: 0, y: 0, zoom: 1 }, homeViewport: { x: 0, y: 0, zoom: 1 },
    locked: false, nodes: [], edges: [], selectedNodeId: null, canUndo: false, canRedo: false,
    onSelectNode: vi.fn(), onSelectEdge: vi.fn(), onCreateNode: vi.fn(async () => undefined),
    onMoveNode: vi.fn(async () => undefined), onResizeNode: vi.fn(async () => undefined),
    onConnect: vi.fn(async () => undefined), onDeleteNode: vi.fn(async () => undefined),
    onDuplicateNode: vi.fn(async () => undefined), onViewport: vi.fn(async () => undefined),
    onUndo: vi.fn(async () => undefined), onRedo: vi.fn(async () => undefined),
    onAutoLayout: vi.fn(async () => undefined), onLockChange: vi.fn(async () => undefined),
    onSetHome: vi.fn(async () => undefined)
  };
}

describe("canvas interaction", () => {
  it("keeps action and project node headings one level below the canvas page", () => {
    render(<><h1>Canvas</h1><WorkNodeCard {...({ data: { node: { title: "Action example", nodeType: "task", status: "not_started", weight: 1 } as WorkNode }, selected: false } as ComponentProps<typeof WorkNodeCard>)} /><FolderProjectNode {...({ data: { node: { name: "Project example", status: "active", currentProgress: 0, projectType: "long_term" } as FolderMemberNode }, selected: false } as ComponentProps<typeof FolderProjectNode>)} /></>);
    expect(screen.getByRole("heading", { name: "Action example", level: 2 })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Project example", level: 2 })).toBeInTheDocument();
  });
  it("names the zoom controls as a semantic group with individually named buttons", () => {
    render(<WorkTreeCanvas {...props()} />);
    expect(screen.getByRole("group", { name: "画布缩放" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "放大画布" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "缩小画布" })).toBeInTheDocument();
  });
  it("clears the mutually exclusive selection once per blank-pane click", () => {
    const callbacks = props();
    render(<WorkTreeCanvas {...callbacks} />);
    fireEvent.click(screen.getByTestId("pane"));
    expect(callbacks.onSelectNode).toHaveBeenCalledExactlyOnceWith(null);
    expect(callbacks.onSelectEdge).not.toHaveBeenCalled();
  });
  it("offers discoverable pan mode without creating or zooming on a pane double click", async () => {
    const user = userEvent.setup(); const callbacks = props();
    render(<WorkTreeCanvas {...callbacks} />);
    expect(screen.getByTestId("pane")).toHaveAttribute("data-double-zoom", "false");
    await user.click(screen.getByRole("button", { name: "漫游画布" }));
    expect(screen.getByRole("button", { name: "漫游画布" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByTestId("pane")).toHaveAttribute("data-draggable", "false");
    fireEvent.doubleClick(screen.getByTestId("pane"));
    expect(callbacks.onCreateNode).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "选择与编辑" }));
    fireEvent.doubleClick(screen.getByTestId("pane"));
    expect(callbacks.onCreateNode).toHaveBeenCalledOnce();
    await user.click(screen.getByRole("button", { name: "显示缩略图" }));
    expect(screen.queryByLabelText("画布缩略图")).not.toBeInTheDocument();
  });

  it("provides focus, Escape dismissal and viewport containment for the node menu", async () => {
    const user = userEvent.setup();
    render(<WorkTreeCanvas {...props()} />);
    fireEvent.contextMenu(screen.getByRole("button", { name: "合成行动" }), { clientX: 9999, clientY: 9999 });
    const menu = screen.getByRole("menu");
    expect(parseFloat(menu.style.left)).toBeLessThan(window.innerWidth);
    expect(parseFloat(menu.style.top)).toBeLessThan(window.innerHeight);
    expect(screen.getByRole("menuitem", { name: "复制节点" })).toHaveFocus();
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
  });

  it("renders a grouping container without progress weight or a completion status", () => {
    const data = { node: { id: "group", title: "合成分组", nodeType: "container", weight: 5, status: "not_started" } as WorkNode };
    render(<WorkNodeCard {...({ data, selected: false } as ComponentProps<typeof WorkNodeCard>)} />);
    expect(screen.getByText("分组")).toBeInTheDocument();
    expect(screen.getByText("不计入进度")).toBeInTheDocument();
    expect(screen.queryByText("5×")).not.toBeInTheDocument();
    expect(screen.queryByText("未开始")).not.toBeInTheDocument();
  });

  it("does not offer history or viewport mutations while locked", () => {
    render(<WorkTreeCanvas {...props()} locked canUndo canRedo />);
    expect(screen.getByRole("button", { name: "撤销" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "重做" })).toBeDisabled();
    expect(screen.getByRole("button", { name: /^归位$/ })).toBeDisabled();
  });

  it("allows inspecting a locked node without opening a mutation menu", async () => {
    const callbacks = props();
    render(<WorkTreeCanvas {...callbacks} locked />);
    await userEvent.click(screen.getByRole("button", { name: "合成行动" }));
    expect(callbacks.onSelectNode).toHaveBeenCalledWith("node");
    fireEvent.contextMenu(screen.getByRole("button", { name: "合成行动" }));
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
  });

  it("uses Space and Shift as temporary pan keys without intercepting text entry", () => {
    render(<><input aria-label="合成标题" /><WorkTreeCanvas {...props()} /></>);
    fireEvent.keyDown(screen.getByLabelText("合成标题"), { key: " ", code: "Space" });
    expect(screen.getByTestId("pane")).toHaveAttribute("data-draggable", "true");
    fireEvent.keyDown(window, { key: " ", code: "Space" });
    fireEvent.keyDown(window, { key: "Shift", code: "ShiftLeft" });
    expect(screen.getByTestId("pane")).toHaveAttribute("data-draggable", "false");
    fireEvent.keyUp(window, { key: " ", code: "Space" });
    expect(screen.getByTestId("pane")).toHaveAttribute("data-draggable", "false");
    fireEvent.keyUp(window, { key: "Shift", code: "ShiftLeft" });
    expect(screen.getByTestId("pane")).toHaveAttribute("data-draggable", "true");
  });

  it("offers the same explicit pan mode and dismissible menu for a folder canvas", async () => {
    const callbacks = props();
    const user = userEvent.setup();
    render(<FolderTreeCanvas
      initialViewport={callbacks.initialViewport} homeViewport={callbacks.homeViewport}
      locked={false} nodes={[]} edges={[]} selectedProjectId={null}
      onSelectProject={vi.fn()} onOpenProject={vi.fn()}
      onMoveNode={callbacks.onMoveNode} onResizeNode={callbacks.onResizeNode}
      onConnect={callbacks.onConnect} onSelectEdge={callbacks.onSelectEdge}
      onRemoveProject={callbacks.onDeleteNode} onViewport={callbacks.onViewport}
      onAutoLayout={callbacks.onAutoLayout} onLockChange={callbacks.onLockChange} onSetHome={callbacks.onSetHome}
    />);
    await user.click(screen.getByRole("button", { name: "漫游画布" }));
    expect(screen.getByTestId("pane")).toHaveAttribute("data-draggable", "false");
    await user.click(screen.getByRole("button", { name: "选择与编辑" }));
    fireEvent.contextMenu(screen.getByRole("button", { name: "合成行动" }));
    expect(screen.getByRole("menuitem", { name: "打开项目工作树" })).toHaveFocus();
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
  });

  it("switches UI language without resetting pan mode or translating user titles", async () => {
    localStorage.setItem("scheduleos.locale", "zh-CN");
    function Demo() {
      const { setLocale } = useI18n();
      const data = { node: { title: "未开始", nodeType: "task", status: "not_started", weight: 1 } as WorkNode };
      return <><button onClick={() => setLocale("en")}>English</button><WorkTreeCanvas {...props()} /><WorkNodeCard {...({ data, selected: false } as ComponentProps<typeof WorkNodeCard>)} /></>;
    }
    const user = userEvent.setup();
    render(<I18nProvider><Demo /></I18nProvider>);
    await user.click(screen.getByRole("button", { name: "漫游画布" }));
    await user.click(screen.getByRole("button", { name: "English" }));
    expect(screen.getByRole("button", { name: "Pan canvas" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("heading", { name: "未开始" })).toBeInTheDocument();
    expect(screen.getByText("Not started")).toBeInTheDocument();
    localStorage.removeItem("scheduleos.locale");
  });
});
