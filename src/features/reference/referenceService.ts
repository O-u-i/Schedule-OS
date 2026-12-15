import { invoke } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";
import type { ReferenceResponse } from "./types";
export { readMarks, saveMarks, type Mark, type Marks, type ReviewState } from "../../infrastructure/database/referenceMarkStorage";

async function request(action: string, path?: string): Promise<ReferenceResponse> {
  try {
    return await invoke<ReferenceResponse>("handle_reference_request", { request: { action, ...(path ? { path } : {}) } });
  } catch (cause) {
    if (cause instanceof TypeError && cause.message.includes("invoke")) throw new Error("无法连接桌面应用的本地参考接口。");
    throw cause;
  }
}

export const referenceService = {
  read: () => request("read"),
  readWorkspace: () => request("read_workspace"),
  refresh: () => request("refresh"),
  readSchedule: () => request("read_schedule"),
  async chooseAndBind(): Promise<ReferenceResponse | null> {
    const path = await open({ title: "选择大纲入口 Markdown", multiple: false, directory: false, filters: [{ name: "Markdown", extensions: ["md"] }] });
    return path ? request("bind", path) : null;
  }
};
