import { useI18n } from "../../../shared/i18n";
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Panel, useReactFlow } from "@xyflow/react";
import { WorkspaceIcon } from "./WorkspaceIcon";

export function CanvasZoomControls() {
  const { t } = useI18n();
  const flow = useReactFlow();
  return <Panel position="bottom-right" className="react-flow__controls" role="group" aria-label={t("画布缩放")}>
    <button className="react-flow__controls-button" aria-label={t("放大画布")} title={t("放大画布")} onClick={() => void flow.zoomIn()}><WorkspaceIcon name="plus" /></button>
    <button className="react-flow__controls-button" aria-label={t("缩小画布")} title={t("缩小画布")} onClick={() => void flow.zoomOut()}><WorkspaceIcon name="minus" /></button>
    <button className="react-flow__controls-button" aria-label={t("适应画布")} title={t("适应画布")} onClick={() => void flow.fitView({ padding: 0.2 })}><WorkspaceIcon name="fit" /></button>
  </Panel>;
}

interface ToolbarProps {
  label: string;
  kind?: "actions" | "projects";
  locked: boolean;
  panMode: boolean;
  showMiniMap: boolean;
  onPanMode: (value: boolean) => void;
  onMiniMap: (value: boolean) => void;
  children: ReactNode;
}

export function CanvasToolbar(props: ToolbarProps) {
  const { t } = useI18n();
  return <div className="worktree-toolbar canvas-dock" role="toolbar" aria-label={props.label}>
    <div className="canvas-dock__modes" role="group" aria-label={t("画布交互方式")} >
      <button aria-label={t("选择与编辑")}  title={t("选择、拖动节点，空白处框选")}  aria-pressed={!props.panMode} disabled={props.locked} onClick={() => props.onPanMode(false)}>
        <svg viewBox="0 0 20 20" aria-hidden="true"><path d="m5 3 10 7-5 1-2 5z" /></svg><span>{t("选择")}</span>
      </button>
      <button aria-label={t("漫游画布")}  title={t("拖动空白处或节点浏览画布；也可按住空格或 Shift 临时漫游")}  aria-pressed={props.panMode} disabled={props.locked} onClick={() => props.onPanMode(true)}>
        <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 2v16M2 10h16M7 5l3-3 3 3M7 15l3 3 3-3M5 7l-3 3 3 3M15 7l3 3-3 3" /></svg><span>{t("漫游")}</span>
      </button>
    </div>
    {props.children}
    <button className="canvas-dock__map" aria-label={t("显示缩略图")}  title={t("显示或隐藏画布缩略图")}  aria-pressed={props.showMiniMap} onClick={() => props.onMiniMap(!props.showMiniMap)}>{t("缩略图")}</button>
    <details className="canvas-help">
      <summary aria-label={t("画布操作帮助")} >?</summary>
      <div>
        <strong>{t("把想法接成路径")}</strong>
        <p>{t("选择节点查看详情，拖动节点两侧圆点建立关系。")}</p>
        <p>{t("按住空格或 Shift，或切换「漫游」拖动画布；滚轮缩放，双指可缩放。")}</p>
        <p>{t(props.kind === "projects" ? "点击「打开项目」或双击项目进入工作树；右键可移到未归类。" : "选择模式下双击空白新建行动，右键节点可复制或移除。")}</p>
        <p>{t("「锁定」冻结位置与编辑；解锁后继续。")}</p>
      </div>
    </details>
  </div>;
}

export function CanvasContextMenu({ x, y, onClose, children }: {
  x: number; y: number; onClose: () => void; children: ReactNode;
}) {
  const { t } = useI18n();
  const ref = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState({ left: 8, top: 8 });
  useLayoutEffect(() => {
    const menu = ref.current;
    if (!menu) return;
    const previous = document.activeElement as HTMLElement | null;
    const bounds = menu.getBoundingClientRect();
    setPosition({
      left: Math.max(8, Math.min(x, window.innerWidth - Math.max(bounds.width, 180) - 8)),
      top: Math.max(8, Math.min(y, window.innerHeight - Math.max(bounds.height, 100) - 8))
    });
    menu.querySelector<HTMLButtonElement>("button")?.focus();
    const dismiss = (event: KeyboardEvent) => {
      if (event.key === "Escape" || event.key === "Tab") {
        if (event.key === "Escape") event.preventDefault();
        onClose();
      }
    };
    const outside = (event: PointerEvent) => {
      if (!menu.contains(event.target as Node)) onClose();
    };
    window.addEventListener("keydown", dismiss);
    window.addEventListener("pointerdown", outside);
    return () => {
      window.removeEventListener("keydown", dismiss);
      window.removeEventListener("pointerdown", outside);
      if (previous?.isConnected) previous.focus();
    };
  }, [x, y, onClose]);
  return <div ref={ref} className="worktree-context-menu canvas-menu" style={position} role="menu" aria-label={t("节点操作")}
    onClick={(event) => event.stopPropagation()}
    onKeyDown={(event) => {
      if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
      event.preventDefault();
      const items = Array.from(ref.current?.querySelectorAll<HTMLButtonElement>("button") ?? []);
      const current = items.indexOf(document.activeElement as HTMLButtonElement);
      const index = event.key === "Home" ? 0 : event.key === "End" ? items.length - 1 : (current + (event.key === "ArrowDown" ? 1 : -1) + items.length) % items.length;
      items[index]?.focus();
    }}>{children}</div>;
}
