import { useEffect, useState } from "react";
import { subscribeDataChanged } from "../../infrastructure/events/dataChangeBus";
import { settingsService } from "./settingsService";

export function useAnimationsEnabled(): boolean {
  const [enabled, setEnabled] = useState(true);

  useEffect(() => {
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const load = () =>
      settingsService
        .getAnimationsEnabled()
        .then((value) => setEnabled(value && !reduceMotion.matches))
        .catch(() => setEnabled(!reduceMotion.matches));
    void load();
    const onMotionChange = () => void load();
    reduceMotion.addEventListener("change", onMotionChange);
    let unlisten: () => void = () => {};
    void subscribeDataChanged((payload) => {
      if (payload.entity === "settings") void load();
    }).then((cleanup) => {
      unlisten = cleanup;
    });
    return () => {
      reduceMotion.removeEventListener("change", onMotionChange);
      unlisten();
    };
  }, []);

  return enabled;
}
