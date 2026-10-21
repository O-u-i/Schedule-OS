import { describe, expect, it } from "vitest";
import { toErrorMessage } from "./errors";

describe("native error rendering", () => {
  it("preserves Tauri's string rejection so the UI can show the actual safety failure", () => {
    expect(toErrorMessage("预览已过期，请重新预览。")).toBe("预览已过期，请重新预览。");
  });
  it("keeps unknown diagnostics intact and provides an honest fallback for non-messages", () => {
    expect(toErrorMessage("E_NATIVE_SYNTHETIC: validation failed")).toBe("E_NATIVE_SYNTHETIC: validation failed");
    expect(toErrorMessage({ code: 400 })).toBe("发生了未知错误，请重试。");
  });
});
