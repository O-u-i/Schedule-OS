import { emit, listen, type UnlistenFn } from "@tauri-apps/api/event";

const EVENT_NAME = "schedule-data-changed";
const DOM_EVENT = "personal-schedule-data-changed";

export interface DataChangePayload {
  entity: "project" | "schedule" | "progress" | "worktree" | "folder" | "settings";
  id?: string;
}

function isTauri(): boolean {
  return "__TAURI_INTERNALS__" in window;
}

export async function publishDataChanged(
  entity: DataChangePayload["entity"],
  id?: string
): Promise<void> {
  const payload = { entity, id };
  window.dispatchEvent(new CustomEvent(DOM_EVENT, { detail: payload }));
  if (isTauri()) await emit(EVENT_NAME, payload);
}

export async function subscribeDataChanged(
  callback: (payload: DataChangePayload) => void
): Promise<UnlistenFn> {
  const onDom = (event: Event) => callback((event as CustomEvent<DataChangePayload>).detail);
  window.addEventListener(DOM_EVENT, onDom);
  let unlistenTauri: UnlistenFn = () => undefined;
  if (isTauri()) {
    unlistenTauri = await listen<DataChangePayload>(EVENT_NAME, (event) =>
      callback(event.payload)
    );
  }
  return () => {
    window.removeEventListener(DOM_EVENT, onDom);
    unlistenTauri();
  };
}
