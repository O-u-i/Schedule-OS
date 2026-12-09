import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import { DotSettings } from "./DotSettings";
import { dotSettingsService, type DotChoices } from "./dotSettingsService";

vi.mock("./dotSettingsService", () => ({ dotSettingsService: { read: vi.fn(), save: vi.fn(), clear: vi.fn() } }));
afterEach(() => Reflect.deleteProperty(window, "__TAURI_INTERNALS__"));

it("offers only reference themes and workspace folders at the top level", async () => {
  Object.defineProperty(window, "__TAURI_INTERNALS__", { configurable: true, value: {} });
  const scopes: DotChoices["scopes"] = [
    ...Array.from({ length: 5 }, (_, i) => ({ id: `reference:t${i}`, kind: "reference" as const, title: `Synthetic theme ${i}` })),
    ...Array.from({ length: 5 }, (_, i) => ({ id: `folder:f${i}`, kind: "folder" as const, title: `Synthetic folder ${i}` }))
  ];
  const choices = {
    scopes, workspace_read: false, workspace_write: false
  };
  vi.mocked(dotSettingsService.read).mockResolvedValue(choices);
  const user = userEvent.setup();
  render(<MemoryRouter><DotSettings disabled={false} /></MemoryRouter>);
  await user.click(await screen.findByRole("combobox", { name: "计划来源" }));
  const menu = screen.getByRole("listbox", { name: "计划来源" });
  const actual = within(menu).getAllByRole("option").filter(option => option.getAttribute("aria-disabled") !== "true");
  expect(actual.map(item => item.textContent)).toEqual(scopes.map(item => item.title));
  expect(menu).not.toHaveTextContent("Synthetic child");
  expect(menu).not.toHaveTextContent("folder:f0");
  await user.click(within(menu).getByRole("option", { name: "Synthetic theme 0" }));
  expect(screen.getByRole("link", { name: "打开所选来源" })).toHaveAttribute("href", "/plan/t0");
  await user.click(screen.getByRole("combobox", { name: "计划来源" }));
  await user.click(screen.getByRole("option", { name: "Synthetic folder 0" }));
  expect(screen.getByRole("link", { name: "打开所选来源" })).toHaveAttribute("href", "/work-trees/folders/f0");
});

it("keeps agenda writes off until separately enabled, and removes write access when read is turned off", async () => {
  Object.defineProperty(window, "__TAURI_INTERNALS__", { configurable: true, value: {} });
  const choices: DotChoices = { scopes: [], workspace_read: false, workspace_write: false };
  vi.mocked(dotSettingsService.read).mockResolvedValue(choices);
  vi.mocked(dotSettingsService.save).mockImplementation(async (read, write) => ({ ...choices, workspace_read: read, workspace_write: write }));
  const user = userEvent.setup();
  render(<MemoryRouter><DotSettings disabled={false} /></MemoryRouter>);
  const allowRead = await screen.findByRole("checkbox", { name: /允许 Dot 读取/ });
  const allowWrite = screen.getByRole("checkbox", { name: /允许 Dot 在我授权时新增/ });
  expect(allowWrite).toBeDisabled();
  await user.click(allowRead);
  await waitFor(() => expect(allowWrite).toBeEnabled());
  expect(allowWrite).not.toBeChecked();
  await user.click(allowWrite);
  await waitFor(() => expect(allowWrite).toBeChecked());
  await user.click(allowRead);
  await waitFor(() => expect(allowWrite).toBeDisabled());
  expect(allowWrite).not.toBeChecked();
});
