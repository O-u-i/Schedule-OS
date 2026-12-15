import { getCurrentWindow } from "@tauri-apps/api/window";

export function hasDesktopBridge(): boolean {
  return "__TAURI_INTERNALS__" in window;
}

export function windowLabel(): string {
  return hasDesktopBridge() ? getCurrentWindow().label : "main";
}
