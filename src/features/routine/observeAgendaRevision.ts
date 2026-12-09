import { planService } from "../planning/planService";

// An external CLI writes the same master but cannot emit this process's UI event.
export function observeAgendaRevision(reload: () => Promise<unknown>) {
  let active = true;
  let checking = false;
  let loaded = "";
  const check = async () => {
    if (!active || checking || document.visibilityState !== "visible") return;
    checking = true;
    try {
      const version = await planService.version();
      const key = `${version.master_id}:${version.revision}`;
      if (active && document.visibilityState === "visible" && key !== loaded && await reload() !== false) loaded = key;
    } catch { /* Retry the revision; keep existing data and drafts. */ }
    finally { checking = false; }
  };
  const timer = window.setInterval(check, 5000);
  document.addEventListener("visibilitychange", check);
  return () => {
    active = false;
    window.clearInterval(timer);
    document.removeEventListener("visibilitychange", check);
  };
}
