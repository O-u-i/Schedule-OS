import { useI18n } from "../../shared/i18n";
import { useEffect, useRef, useState } from "react";

/** Shared by project and folder canvases; held pan keys never override text entry. */
export function useCanvasInteraction() {
  const [panMode, setPanMode] = useState(false);
  const [temporaryPan, setTemporaryPan] = useState(false);
  const held = useRef(new Set<string>());
  const [showMiniMap, setShowMiniMap] = useState(true);
  useEffect(() => {
    const down = (event: KeyboardEvent) => {
      const target = event.target instanceof Element ? event.target : null;
      if (target?.closest("input, textarea, select, [contenteditable=true]")) return;
      if (event.key !== "Shift" && event.code !== "Space") return;
      if (event.code === "Space" && target?.closest("button, a, summary, [role=button], [role=menuitem]")) return;
      if (event.code === "Space") event.preventDefault();
      held.current.add(event.code === "Space" ? "Space" : "Shift");
      setTemporaryPan(true);
    };
    const up = (event: KeyboardEvent) => {
      held.current.delete(event.code === "Space" ? "Space" : event.key);
      setTemporaryPan(held.current.size > 0);
    };
    const blur = () => { held.current.clear(); setTemporaryPan(false); };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", blur);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", blur);
    };
  }, []);
  return { panMode, setPanMode, panning: panMode || temporaryPan, showMiniMap, setShowMiniMap };
}

export function useCanvasAriaLabels() {
  const { t } = useI18n();
  return {
    "controls.ariaLabel": t("画布缩放"),
    "controls.zoomIn.ariaLabel": t("放大画布"),
    "controls.zoomOut.ariaLabel": t("缩小画布"),
    "controls.fitView.ariaLabel": t("适应画布"),
    "minimap.ariaLabel": t("画布缩略图"),
    "handle.ariaLabel": t("连接点"),
    "node.a11yDescription.default": t("使用方向键移动节点，按 Enter 选中，Escape 取消。"),
    "node.a11yDescription.keyboardDisabled": t("按 Enter 选中节点，Escape 取消。"),
    "node.a11yDescription.ariaLiveMessage": ({ x, y }: { direction: string; x: number; y: number }) => t("节点位置已更新：{x}，{y}。", { x: Math.round(x), y: Math.round(y) }),
    "edge.a11yDescription.default": t("按 Enter 选中关系，Escape 取消。")
  };
}
