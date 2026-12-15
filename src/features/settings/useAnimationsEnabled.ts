import { useEffect, useState } from "react";
import { subscribeDataChanged } from "../../infrastructure/events/dataChangeBus";
import { settingsService } from "./settingsService";

export function useAnimationsEnabled(): boolean {
  const [enabled, setEnabled] = useState(true);

  useEffect(() => {
    let active = true;
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const load = () =>
      settingsService
        .getAnimationsEnabled()
        .then((value) => { if (active) setEnabled(value && !reduceMotion.matches); })
        .catch(() => { if (active) setEnabled(!reduceMotion.matches); });
    void load();
    const onMotionChange = () => void load();
    reduceMotion.addEventListener("change", onMotionChange);
    let unlisten: () => void = () => {};
    void subscribeDataChanged((payload) => {
      if (active && payload.entity === "settings") void load();
    }).then((cleanup) => {
      if (active) unlisten = cleanup; else cleanup();
    }).catch(() => { if (active) setEnabled(false); });
    return () => {
      active = false;
      reduceMotion.removeEventListener("change", onMotionChange);
      unlisten();
    };
  }, []);

  return enabled;
}
