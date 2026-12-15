import { emitTo, listen, type UnlistenFn } from "@tauri-apps/api/event";
import { hasDesktopBridge, windowLabel } from "../platform/runtime";

const EVENT_NAME = "schedule-data-changed";
const DOM_EVENT = "personal-schedule-data-changed";

export interface DataChangePayload {
  entity: "project" | "schedule" | "progress" | "worktree" | "folder" | "settings";
  id?: string;
}

export async function publishDataChanged(
  entity: DataChangePayload["entity"],
  id?: string
): Promise<void> {
  const payload = { entity, id };
  window.dispatchEvent(new CustomEvent(DOM_EVENT, { detail: payload }));
  // The local DOM notification is synchronous, even if the peer is unavailable.
  if (hasDesktopBridge()) await emitTo(windowLabel() === "widget" ? "main" : "widget", EVENT_NAME, payload);
}

export async function subscribeDataChanged(
  callback: (payload: DataChangePayload) => void
): Promise<UnlistenFn> {
  const onDom = (event: Event) => callback((event as CustomEvent<DataChangePayload>).detail);
  window.addEventListener(DOM_EVENT, onDom);
  let unlistenTauri: UnlistenFn = () => undefined;
  try {
    if (hasDesktopBridge()) {
      unlistenTauri = await listen<DataChangePayload>(EVENT_NAME, event => callback(event.payload), {
        target: { kind: "WebviewWindow", label: windowLabel() }
      });
    }
  } catch (cause) {
    window.removeEventListener(DOM_EVENT, onDom);
    throw cause;
  }
  return () => {
    window.removeEventListener(DOM_EVENT, onDom);
    unlistenTauri();
  };
}
