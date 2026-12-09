import { invoke } from "@tauri-apps/api/core";
import type { ApplyResult, PackageCatalog, PackagePreview, PlanOperation, PlanPackage, PlanSnapshot } from "./types";

async function request<T>(action: string, input: Record<string, unknown> = {}): Promise<T> {
  try { return await invoke<T>("handle_plan_request", { request: { action, ...input } }); }
  catch (cause) {
    if (cause instanceof TypeError && cause.message.includes("invoke")) throw new Error("无法连接桌面应用的本地计划接口，请在 Schedule OS 桌面应用中重试。");
    throw cause;
  }
}

export const planService = {
  read: () => request<PlanSnapshot>("read_workspace"),
  version: () => request<Pick<PlanSnapshot, "master_id" | "revision">>("workspace_version"),
  listPackages: () => request<PackageCatalog>("list_packages"),
  previewFile: (name: string) => request<PackagePreview>("preview_package", { name }),
  previewManual: (snapshot: PlanSnapshot, summary: string, operations: PlanOperation[]) => {
    const planPackage: PlanPackage = { protocol_version: 1, package_id: crypto.randomUUID(), master_id: snapshot.master_id, base_revision: snapshot.revision, source: "manual", summary, operations };
    return request<PackagePreview>("preview_package", { package: planPackage });
  },
  apply: (preview: PackagePreview, confirmed: boolean) => request<ApplyResult>("apply_package", { preview_token: preview.preview_token, confirm_risks: confirmed }),
  exportSnapshot: () => request<{ path: string; revision: number; snapshot_stale: boolean }>("export_snapshot"),
  configureExchange: (directory: string) => request<{ exchange_directory: string }>("configure_exchange", { directory })
};
