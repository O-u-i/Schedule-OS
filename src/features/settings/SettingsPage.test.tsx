import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { SettingsPage } from "./SettingsPage";
import { I18nProvider } from "../../shared/i18n";
import { backupService } from "../../infrastructure/platform/backupService";

vi.mock("../../infrastructure/platform/autostartService", () => ({ autostartService: { getEnabled: vi.fn(async () => false) } }));
vi.mock("../../infrastructure/platform/windowService", () => ({ windowService: { showWidget: vi.fn() } }));
vi.mock("./settingsService", () => ({ settingsService: { getAnimationsEnabled: vi.fn(async () => false) } }));
vi.mock("../../infrastructure/platform/backupService", () => ({ backupService: { createDataPackage: vi.fn(async () => false), chooseRestoreFile: vi.fn(async () => null), validateAndRestore: vi.fn() } }));

describe("settings interface language", () => {
  beforeEach(() => { vi.clearAllMocks(); localStorage.clear(); });
  it("passes the active language to native dialogs without starting a cancelled restore", async () => {
    const { container } = render(<I18nProvider><SettingsPage /></I18nProvider>);
    expect(screen.getByRole("option", { name: "英语" })).toBeInTheDocument();
    fireEvent.change(screen.getByRole("combobox", { name: "界面语言" }), { target: { value: "en" } });
    expect(screen.getByRole("option", { name: "Simplified Chinese" })).toBeInTheDocument();
    expect(container.textContent).not.toMatch(/[\u3400-\u9fff]/);
    for (const element of container.querySelectorAll("[aria-label],[title]")) {
      expect(element.getAttribute("aria-label") ?? "").not.toMatch(/[\u3400-\u9fff]/);
      expect(element.getAttribute("title") ?? "").not.toMatch(/[\u3400-\u9fff]/);
    }
    fireEvent.click(screen.getByRole("button", { name: "Export data package" }));
    await waitFor(() => expect(backupService.createDataPackage).toHaveBeenCalledWith(expect.objectContaining({ exportTitle: "Export Personal Schedule OS data package", packageName: "Personal Schedule OS data package" })));
    await waitFor(() => expect(screen.getByRole("button", { name: "Restore from package" })).toBeEnabled());
    fireEvent.click(screen.getByRole("button", { name: "Restore from package" }));
    await waitFor(() => expect(backupService.chooseRestoreFile).toHaveBeenCalledWith(expect.objectContaining({ restoreTitle: "Choose a Personal Schedule OS data package or legacy backup", legacyName: "Legacy SQLite backup" })));
    expect(backupService.validateAndRestore).not.toHaveBeenCalled();
  });
});
