import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { I18nProvider, useI18n } from "./i18n";
import { syncNativeLocale } from "../infrastructure/platform/localeService";

vi.mock("../infrastructure/platform/localeService", () => ({ syncNativeLocale: vi.fn(async () => {}) }));

function Editor() {
  const { t, locale, setLocale } = useI18n();
  return <><button onClick={() => setLocale(locale === "en" ? "zh-CN" : "en")}>{t("设置")}</button><label>{t("名称")}<input defaultValue="我的项目名称" /></label><p>{t("共 {count} 项", { count: 3 })}</p><p>我的项目名称</p><output>{"设置"}</output><span>{t("n-1：改变重要优先级。")}</span><aside>{t("Unknown native diagnostic: E_TEST")}</aside><small>{t("E_TEST: 未知状态")}</small></>;
}
function Diagnostic({ message }: { message: string }) {
  const { t } = useI18n();
  return <output>{t(message)}</output>;
}

describe("application language", () => {
  it("keeps native diagnostic details out of application console messages", async () => {
    const warning = vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.mocked(syncNativeLocale).mockRejectedValueOnce(new Error("synthetic-private-name"));
    try {
      render(<I18nProvider><Editor /></I18nProvider>);
      await waitFor(() => expect(warning).toHaveBeenCalled());
      expect(warning).toHaveBeenCalledWith("Native interface language synchronization failed");
    } finally { warning.mockRestore(); }
  });
  beforeEach(() => { localStorage.clear(); vi.clearAllMocks(); });
  it("defaults to Chinese without a provider", () => {
    render(<Editor />);
    expect(screen.getByRole("button", { name: "设置" })).toBeInTheDocument();
    expect(screen.getByText("共 3 项")).toBeInTheDocument();
  });
  it("switches and persists language without remounting or translating user content", () => {
    render(<I18nProvider><Editor /></I18nProvider>);
    expect(syncNativeLocale).toHaveBeenLastCalledWith("zh-CN");
    const input = screen.getByRole("textbox");
    fireEvent.change(input, { target: { value: "尚未保存的标题" } });
    fireEvent.click(screen.getByRole("button", { name: "设置" }));
    expect(screen.getByRole("button", { name: "Settings" })).toBeInTheDocument();
    expect(screen.getByText("3 items")).toBeInTheDocument();
    expect(screen.getByRole("textbox")).toBe(input);
    expect(input).toHaveValue("尚未保存的标题");
    expect(screen.getByText("我的项目名称")).toBeInTheDocument();
    expect(screen.getByText("设置", { selector: "output" })).toBeInTheDocument();
    expect(screen.getByText("n-1: an important priority will change.")).toBeInTheDocument();
    expect(screen.getByText("Unknown native diagnostic: E_TEST")).toBeInTheDocument();
    expect(screen.getByText("E_TEST: 未知状态")).toBeInTheDocument();
    expect(localStorage.getItem("scheduleos.locale")).toBe("en");
    expect(document.documentElement.lang).toBe("en");
    expect(syncNativeLocale).toHaveBeenLastCalledWith("en");
    fireEvent.click(screen.getByRole("button", { name: "Settings" }));
    expect(input).toHaveValue("尚未保存的标题");
    expect(document.documentElement.lang).toBe("zh-CN");
    expect(syncNativeLocale).toHaveBeenLastCalledWith("zh-CN");
  });
  it("reads the saved locale", () => {
    localStorage.setItem("scheduleos.locale", "en");
    render(<I18nProvider><Editor /></I18nProvider>);
    expect(screen.getByRole("button", { name: "Settings" })).toBeInTheDocument();
  });
  it("localizes the explicit calendar jump action", () => {
    localStorage.setItem("scheduleos.locale", "en");
    render(<I18nProvider><Diagnostic message="前往" /></I18nProvider>);
    expect(screen.getByRole("status")).toHaveTextContent("Go");
  });
  it("still switches when browser storage is unavailable", () => {
    const get = vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error("unavailable"); });
    const set = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("unavailable"); });
    try {
      render(<I18nProvider><Editor /></I18nProvider>);
      fireEvent.click(screen.getByRole("button", { name: "设置" }));
      expect(screen.getByRole("button", { name: "Settings" })).toBeInTheDocument();
    } finally { get.mockRestore(); set.mockRestore(); }
  });
  it("updates an existing window from a cross-window storage event", () => {
    render(<I18nProvider><Editor /></I18nProvider>);
    const input = screen.getByRole("textbox");
    fireEvent.change(input, { target: { value: "保留" } });
    fireEvent(window, new StorageEvent("storage", { key: "scheduleos.locale", newValue: "en" }));
    expect(screen.getByRole("button", { name: "Settings" })).toBeInTheDocument();
    expect(input).toHaveValue("保留");
    expect(syncNativeLocale).toHaveBeenLastCalledWith("en");
  });
  it.each([
    ["主本已读取，但反馈快照导出失败：所选数据包不存在。", "The plan master was read, but exporting the feedback snapshot failed: The selected data package does not exist."],
    ["主本已读取，交换目录暂不可读：交换目录不存在。", "The plan master was read, but the exchange directory is unavailable: The exchange directory does not exist."],
    ["主本已读取，交换目录暂不可读：计划操作失败：Access denied C:/设置", "The plan master was read, but the exchange directory is unavailable: Planning operation failed: Access denied C:/设置"],
    ["主本已保存，但反馈快照尚未更新。请重试导出。", "Changes are saved, but the feedback snapshot has not updated. Retry exporting."],
    ["主本已保存，但反馈快照尚未更新。无法读取数据库：E_TEST: 未知状态", "Changes are saved, but the feedback snapshot has not updated. Could not read the database: E_TEST: 未知状态"],
    ["主本已读取，但反馈快照导出失败：C:/设置/计划.sqlite3", "The plan master was read, but exporting the feedback snapshot failed: C:/设置/计划.sqlite3"],
    ["恢复失败（读取并校验数据包）：所选备份文件不存在。。当前数据库未被替换。", "Restore failed while reading and validating the package: The selected backup file does not exist.. The current database was not replaced."],
    ["数据库已经恢复，但重新启动应用失败：E_TEST: 未知状态。请完全退出应用后重新打开。", "The database was restored, but restarting the app failed: E_TEST: 未知状态. Fully quit and reopen the app."],
    ["无法清理 SQLite 旁路文件 C:/设置：access denied", "Could not remove SQLite sidecar file C:/设置: access denied"],
    ["原子替换数据库失败：移除旧数据库失败：access denied；已自动恢复原数据库。", "Could not atomically replace the database: Could not remove the old database: access denied; the original database was restored automatically."]
  ])("localizes app-owned diagnostics but preserves raw details: %s", (message, expected) => {
    localStorage.setItem("scheduleos.locale", "en");
    render(<I18nProvider><Diagnostic message={message} /></I18nProvider>);
    expect(screen.getByRole("status")).toHaveTextContent(expected);
  });
  it.each(["constructor", "toString", "__proto__"])("preserves unknown diagnostic %s instead of reading object prototypes", (message) => {
    localStorage.setItem("scheduleos.locale", "en");
    render(<I18nProvider><Diagnostic message={message} /></I18nProvider>);
    expect(screen.getByRole("status")).toHaveTextContent(message);
  });
});
