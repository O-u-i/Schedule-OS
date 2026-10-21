import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AppShell } from "./AppShell";
import { autostartService } from "../infrastructure/platform/autostartService";
import { I18nProvider } from "../shared/i18n";
vi.mock("../infrastructure/platform/autostartService", () => ({ autostartService: { getEnabled: vi.fn(async () => true), ensureDefault: vi.fn(), setEnabled: vi.fn() } }));
vi.mock("../infrastructure/platform/windowService", () => ({ windowService: { showWidget: vi.fn() } }));
describe("safe application startup", () => {
  beforeEach(() => vi.clearAllMocks());
  it("uses density-matched vector artwork instead of minifying the full-size master", () => {
    const { container } = render(<MemoryRouter><AppShell /></MemoryRouter>);
    const logo = container.querySelector(".brand__mark img");
    expect(logo).toHaveAttribute("src", "/logo-54.svg");
    expect(logo).toHaveAttribute("srcset", "/logo-108.svg 2x");
    expect(logo).toHaveAttribute("width", "54");
    expect(logo).toHaveAttribute("height", "54");
  });
  it("only reads autostart status and never changes the current system preference", async () => {
    render(<MemoryRouter><AppShell /></MemoryRouter>);
    expect(screen.getByRole("navigation", { name: "主导航" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "每周作息参考" })).toHaveAttribute("href", "/weekly");
    expect(screen.getByRole("link", { name: "日历与打卡" })).toHaveAttribute("href", "/calendar");
    await waitFor(() => expect(autostartService.getEnabled).toHaveBeenCalledOnce());
    expect(autostartService.ensureDefault).not.toHaveBeenCalled();
    expect(autostartService.setEnabled).not.toHaveBeenCalled();
  });
  it("switches navigation language without changing routes or startup settings", async () => {
    localStorage.clear();
    render(<I18nProvider><MemoryRouter><AppShell /></MemoryRouter></I18nProvider>);
    expect(screen.getByRole("option", { name: "英语" })).toBeInTheDocument();
    fireEvent.change(screen.getByRole("combobox", { name: "界面语言" }), { target: { value: "en" } });
    expect(screen.getByRole("option", { name: "Simplified Chinese" })).toBeInTheDocument();
    expect(screen.queryByRole("option", { name: "简体中文" })).not.toBeInTheDocument();
    expect(screen.getByRole("navigation", { name: "Main navigation" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Projects & canvas" })).toHaveAttribute("href", "/work-trees");
    expect(screen.getByRole("link", { name: "Today / This week" })).toHaveAttribute("href", "/");
    expect(screen.getByRole("link", { name: "Weekly routine reference" })).toHaveAttribute("href", "/weekly");
    expect(screen.getByRole("link", { name: "Calendar & check-ins" })).toHaveAttribute("href", "/calendar");
    expect(autostartService.setEnabled).not.toHaveBeenCalled();
  });
});
