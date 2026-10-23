import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PlanDataSettings } from "./PlanDataSettings";
import { planService } from "./planService";
import type { usePlanWorkspace } from "./usePlanWorkspace";
import type { PackagePreview, PlanSnapshot } from "./types";

const workspace = vi.hoisted(() => ({ value: null as ReturnType<typeof usePlanWorkspace> | null }));
vi.mock("./usePlanWorkspace", () => ({ usePlanWorkspace: () => workspace.value }));
vi.mock("./planService", () => ({ planService: { previewManual: vi.fn(), apply: vi.fn(), previewFile: vi.fn(), configureExchange: vi.fn(), exportSnapshot: vi.fn() } }));

const master = { master_id: "settings-master", revision: 7, exported_at: "2026-10-23", exchange_directory: "C:/exchange", snapshot_stale: false, goals: [], projects: [], nodes: [], commitments: [], budgets: [], constraints: [], evidence: [] } as PlanSnapshot;
const preview = { master_id: master.master_id, preview_token: "token", package_id: "package", summary: "Review proposal", base_revision: 7, current_revision: 7, already_applied: false, changes: [{ entity: "goal" as const, action: "upsert" as const, id: "goal", label: "Review proposal", before: null, after: { title: "Review proposal" } }], risks: ["改变目标需要确认"], requires_confirmation: true } as PackagePreview;

describe("plan data settings", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    workspace.value = { snapshot: master, catalog: { exchange_directory: "C:/exchange", packages: [], snapshot_stale: false }, loading: false, error: "", reload: vi.fn(async () => undefined), readForPreview: vi.fn(async () => master) };
  });

  it("previews an operation file against the latest master and requires confirmation to apply", async () => {
    const user = userEvent.setup();
    vi.mocked(planService.previewManual).mockResolvedValue(preview);
    vi.mocked(planService.apply).mockResolvedValue({ package_id: "package", already_applied: false, revision: 8, snapshot_stale: false, export_error: null });
    render(<PlanDataSettings />);
    expect(screen.getByRole("complementary", { name: "固定时段与计划交换" })).toBeInTheDocument();
    const operations = [{ entity: "goal", action: "upsert", id: "goal", data: { title: "Review proposal" } }];
    const file = new File([JSON.stringify(operations)], "candidate-operations.json", { type: "application/json" });
    Object.defineProperty(file, "text", { value: async () => JSON.stringify(operations) });
    await user.upload(screen.getByLabelText("预览候选操作文件"), file);
    expect(await screen.findByRole("heading", { name: "Review proposal" })).toBeInTheDocument();
    expect(planService.previewManual).toHaveBeenCalledWith(master, file.name, operations);
    const adopt = screen.getByRole("button", { name: "采用到主本" });
    expect(adopt).toBeDisabled();
    expect(planService.apply).not.toHaveBeenCalled();
    await user.click(screen.getByRole("checkbox"));
    await user.click(adopt);
    await waitFor(() => expect(planService.apply).toHaveBeenCalledWith(preview, true));
    expect(workspace.value?.reload).toHaveBeenCalledOnce();
  });

  it("labels adopted packages and does not offer a second apply action", async () => {
    const user = userEvent.setup();
    vi.mocked(planService.previewFile).mockResolvedValue({ ...preview, already_applied: true });
    workspace.value = {
      ...workspace.value!,
      catalog: {
        exchange_directory: "C:/exchange",
        packages: [{ name: "adopted.plan.json", valid: true, error: null, package_id: "package", summary: "Review proposal", already_applied: true }],
        snapshot_stale: false
      }
    };
    render(<PlanDataSettings />);
    expect(screen.getByText("已采用；可预览核对")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "预览已采用的计划包" }));
    expect(await screen.findByText("已采用过此包；再次确认不会重复生成。")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "已采用" })).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "暂不采用" }));
    expect(planService.apply).not.toHaveBeenCalled();
  });
});
