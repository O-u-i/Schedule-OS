import { invoke, isTauri } from "@tauri-apps/api/core";

// Native menus live outside React, but use the same persisted interface choice.
export async function syncNativeLocale(locale: "zh-CN" | "en"): Promise<void> {
  if (isTauri()) await invoke("set_interface_locale", { locale });
}
