import { renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { I18nProvider } from "../../shared/i18n";
import { useCanvasAriaLabels } from "./useCanvasInteraction";

describe("canvas accessibility language", () => {
  it.each(["zh-CN", "en"])("localizes the library keyboard-disabled instruction in %s", (locale) => {
    localStorage.setItem("scheduleos.locale", locale);
    try {
      const { result } = renderHook(useCanvasAriaLabels, { wrapper: I18nProvider });
      const labels: Record<string, unknown> = result.current;
      expect(labels["node.a11yDescription.keyboardDisabled"]).toBe(locale === "en"
        ? "Press Enter to select a node, or Escape to cancel."
        : "按 Enter 选中节点，Escape 取消。");
    } finally { localStorage.clear(); }
  });
});
