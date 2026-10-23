import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { SettingsPage } from "./SettingsPage";
import { I18nProvider } from "../../shared/i18n";
import { backupService } from "../../infrastructure/platform/backupService";
import { windowService } from "../../infrastructure/platform/windowService";
import { autostartService } from "../../infrastructure/platform/autostartService";

vi.mock("../../infrastructure/platform/autostartService", () => ({ autostartService: { getEnabled: vi.fn(async () => false), setEnabled: vi.fn(async () => undefined) } }));
vi.mock("../../infrastructure/platform/windowService", () => ({ windowService: { showWidget: vi.fn() } }));
vi.mock("./settingsService", () => ({ settingsService: { getAnimationsEnabled: vi.fn(async () => false) } }));
vi.mock("../../infrastructure/platform/backupService", () => ({ backupService: { createDataPackage: vi.fn(async () => false), chooseRestoreFile: vi.fn(async () => null), validateAndRestore: vi.fn() } }));
vi.mock("../projects/projectService", () => ({ projectService: { listArchived: vi.fn(async () => []), restore: vi.fn(), archive: vi.fn() } }));

describe("settings interface language", () => {
  beforeEach(() => { vi.clearAllMocks(); localStorage.clear(); });
  it("passes the active language to native dialogs without starting a cancelled restore", async () => {
    const user = userEvent.setup();
    const { container } = render(<I18nProvider><SettingsPage /></I18nProvider>);
    expect(screen.getByRole("combobox", { name: "界面语言" })).toHaveTextContent("简体中文");
    await user.click(screen.getByRole("combobox", { name: "界面语言" }));
    await user.click(screen.getByRole("option", { name: "英语" }));
    expect(screen.getByRole("combobox", { name: "Interface language" })).toHaveTextContent("English");
    expect(container.textContent).not.toMatch(/[\u3400-\u9fff]/);
    for (const element of container.querySelectorAll("[aria-label],[title]")) {
      expect(element.getAttribute("aria-label") ?? "").not.toMatch(/[\u3400-\u9fff]/);
      expect(element.getAttribute("title") ?? "").not.toMatch(/[\u3400-\u9fff]/);
    }
    await user.click(screen.getByRole("button", { name: "Export data package" }));
    await waitFor(() => expect(backupService.createDataPackage).toHaveBeenCalledWith(expect.objectContaining({ exportTitle: "Export Personal Schedule OS data package", packageName: "Personal Schedule OS data package" })));
    await waitFor(() => expect(screen.getByRole("button", { name: "Restore from package" })).toBeEnabled());
    await user.click(screen.getByRole("button", { name: "Restore from package" }));
    await waitFor(() => expect(backupService.chooseRestoreFile).toHaveBeenCalledWith(expect.objectContaining({ restoreTitle: "Choose a Personal Schedule OS data package or legacy backup", legacyName: "Legacy SQLite backup" })));
    expect(backupService.validateAndRestore).not.toHaveBeenCalled();
  });

  it("reports desktop widget failures instead of leaving the action silent", async () => {
    const user = userEvent.setup();
    vi.mocked(windowService.showWidget).mockRejectedValueOnce(new Error("Widget unavailable"));
    render(<I18nProvider><SettingsPage /></I18nProvider>);
    await user.click(await screen.findByRole("button", { name: "打开缩略窗" }));
    expect(await screen.findByText("Widget unavailable")).toHaveAttribute("role", "alert");
  });

  it("disables both settings switches while one native operation is pending", async () => {
    const user = userEvent.setup();
    let complete!: () => void;
    vi.mocked(autostartService.setEnabled).mockImplementationOnce(() => new Promise<void>((resolve) => { complete = resolve; }));
    render(<I18nProvider><SettingsPage /></I18nProvider>);
    const [startup, motion] = await screen.findAllByRole("switch");
    await user.click(startup);
    expect(startup).toBeDisabled();
    expect(motion).toBeDisabled();
    complete();
    await waitFor(() => expect(startup).toBeEnabled());
  });
});
