import { invoke } from "@tauri-apps/api/core";

export interface DotChoices {
  scopes: { id: string; kind: "reference" | "folder"; title: string }[];
  workspace_read: boolean;
  workspace_write: boolean;
  legacy_binding?: boolean;
  reference_unavailable?: boolean;
}

type Request = { action: "list" | "clear_legacy" } | { action: "set_workspace"; read: boolean; write: boolean };
const request = (value: Request) => invoke<DotChoices>("handle_dot_settings", { request: value });

export const dotSettingsService = {
  read: () => request({ action: "list" }),
  save: (read: boolean, write: boolean) => request({ action: "set_workspace", read, write }),
  clear: () => request({ action: "clear_legacy" })
};
