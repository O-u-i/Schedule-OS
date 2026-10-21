import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { I18nProvider } from "../../shared/i18n";
import { WidgetPage } from "./WidgetPage";

vi.mock("../schedule/scheduleService", () => ({ scheduleService: { listToday: vi.fn(async () => []) } }));
vi.mock("../../infrastructure/events/dataChangeBus", () => ({ subscribeDataChanged: vi.fn(async () => () => {}) }));
vi.mock("../../infrastructure/platform/windowService", () => ({ windowService: {
  restoreWidget: vi.fn(async () => ({ alwaysOnTop: true })),
  watchWidgetState: vi.fn(async () => () => {})
} }));

describe("widget interface language", () => {
  beforeEach(() => { localStorage.clear(); });
  it("switches the whole empty widget without showing the other language", async () => {
    const { container } = render(<I18nProvider><WidgetPage /></I18nProvider>);
    await screen.findByText("今天没有安排");
    expect(container.textContent).not.toMatch(/[A-Za-z]/);
    fireEvent.click(screen.getByRole("button", { name: "切换界面语言" }));
    expect(screen.getByText("Nothing scheduled today")).toBeInTheDocument();
    expect(container.textContent).not.toMatch(/[\u3400-\u9fff]/);
    expect(screen.getByRole("button", { name: "Switch interface language" })).toHaveAttribute("title", "Switch interface language");
    fireEvent.click(screen.getByRole("button", { name: "Switch interface language" }));
    expect(screen.getByText("今天没有安排")).toBeInTheDocument();
    expect(container.textContent).not.toMatch(/[A-Za-z]/);
  });
});
