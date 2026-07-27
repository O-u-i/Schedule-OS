import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import type { Project } from "../projects/domain";

const DRAG_THRESHOLD = 5;

export interface ProjectDragState {
  project: Project | null;
  x: number;
  y: number;
  overDate: string;
  active: boolean;
}

const IDLE_STATE: ProjectDragState = {
  project: null,
  x: 0,
  y: 0,
  overDate: "",
  active: false
};

export function scheduleDateAtPoint(x: number, y: number): string {
  const element = document.elementFromPoint(x, y);
  return element?.closest<HTMLElement>("[data-schedule-date]")?.dataset.scheduleDate ?? "";
}

export function useProjectPointerDrag(
  onDrop: (project: Project, date: string) => void
) {
  const [state, setState] = useState<ProjectDragState>(IDLE_STATE);
  const cleanupRef = useRef<() => void>(() => {});
  const onDropRef = useRef(onDrop);
  onDropRef.current = onDrop;

  useEffect(
    () => () => {
      cleanupRef.current();
      document.body.classList.remove("is-project-dragging");
    },
    []
  );

  const startDrag = (
    project: Project,
    event: ReactPointerEvent<HTMLElement>
  ) => {
    if (event.button !== 0 || event.pointerType === "touch" && !event.isPrimary) return;
    if ((event.target as HTMLElement).closest("button, input, textarea, select, a")) return;

    cleanupRef.current();
    const pointerId = event.pointerId;
    const startX = event.clientX;
    const startY = event.clientY;
    let active = false;

    const cleanup = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", finish);
      window.removeEventListener("pointercancel", cancel);
      document.body.classList.remove("is-project-dragging");
      cleanupRef.current = () => {};
    };

    const move = (pointerEvent: PointerEvent) => {
      if (pointerEvent.pointerId !== pointerId) return;
      const distance = Math.hypot(
        pointerEvent.clientX - startX,
        pointerEvent.clientY - startY
      );
      if (!active && distance < DRAG_THRESHOLD) return;
      if (!active) {
        active = true;
        document.body.classList.add("is-project-dragging");
      }
      pointerEvent.preventDefault();
      setState({
        project,
        x: pointerEvent.clientX,
        y: pointerEvent.clientY,
        overDate: scheduleDateAtPoint(pointerEvent.clientX, pointerEvent.clientY),
        active: true
      });
    };

    const finish = (pointerEvent: PointerEvent) => {
      if (pointerEvent.pointerId !== pointerId) return;
      const date = active
        ? scheduleDateAtPoint(pointerEvent.clientX, pointerEvent.clientY)
        : "";
      cleanup();
      setState(IDLE_STATE);
      if (active && date) onDropRef.current(project, date);
    };

    const cancel = (pointerEvent: PointerEvent) => {
      if (pointerEvent.pointerId !== pointerId) return;
      cleanup();
      setState(IDLE_STATE);
    };

    window.addEventListener("pointermove", move, { passive: false });
    window.addEventListener("pointerup", finish);
    window.addEventListener("pointercancel", cancel);
    cleanupRef.current = cleanup;
  };

  return { dragState: state, startDrag };
}
