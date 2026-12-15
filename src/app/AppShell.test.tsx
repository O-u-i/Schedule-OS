import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AppShell } from "./AppShell";
import { autostartService } from "../infrastructure/platform/autostartService";
import { I18nProvider } from "../shared/i18n";
import "../styles.css";
vi.mock("../infrastructure/platform/autostartService", () => ({ autostartService: { getEnabled: vi.fn(async () => true), ensureDefault: vi.fn(), setEnabled: vi.fn() } }));
vi.mock("../infrastructure/platform/windowService", () => ({ windowService: { showWidget: vi.fn() } }));
describe("safe application startup", () => {
  beforeEach(() => vi.clearAllMocks());
  it("keeps the skip link out of the grid and sizes navigation before any route loads", () => {
    const { container } = render(<MemoryRouter><AppShell /></MemoryRouter>);
    expect(screen.getByRole("link", { name: "跳到主要内容" })).toHaveStyle({ position: "fixed" });
    expect(container.querySelector(".app-shell")).toHaveStyle({ display: "grid" });
    expect(getComputedStyle(document.documentElement).getPropertyValue("--plan-panel")).toBeTruthy();
    const icons = screen.getByRole("navigation").querySelectorAll("svg");
    expect(icons.length).toBeGreaterThan(0);
    for (const icon of icons) expect(icon).toHaveStyle({ width: "19px", height: "19px" });
  });
  it("places daily planning first and leaves legacy module reference data untouched", () => {
    localStorage.clear();
    const legacy = JSON.stringify({ "/plan": "referenced", "/timeline": "not_referenced" });
    localStorage.setItem("scheduleos.reference-status.v1", legacy);
    render(<MemoryRouter><AppShell /></MemoryRouter>);
    const links = screen.getByRole("navigation", { name: "主导航" }).querySelectorAll("a");
    expect(links[0]).toHaveAttribute("href", "/calendar");
    expect(links[1]).toHaveAttribute("href", "/weekly");
    expect(screen.queryByRole("combobox", { name: /参考状态/ })).not.toBeInTheDocument();
    expect(localStorage.getItem("scheduleos.reference-status.v1")).toBe(legacy);
  });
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
    const user = userEvent.setup();
    await user.click(screen.getByRole("combobox", { name: "界面语言" }));
    expect(screen.getByRole("option", { name: "英语" })).toBeInTheDocument();
    await user.click(screen.getByRole("option", { name: "英语" }));
    expect(screen.getByRole("combobox", { name: "Interface language" })).toHaveTextContent("English");
    expect(screen.getByRole("navigation", { name: "Main navigation" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Projects & canvas" })).toHaveAttribute("href", "/work-trees");
    expect(screen.getByRole("link", { name: "Upcoming priorities" })).toHaveAttribute("href", "/");
    expect(screen.getByRole("link", { name: "Weekly routine reference" })).toHaveAttribute("href", "/weekly");
    expect(screen.getByRole("link", { name: "Calendar & check-ins" })).toHaveAttribute("href", "/calendar");
    expect(autostartService.setEnabled).not.toHaveBeenCalled();
  });
});
