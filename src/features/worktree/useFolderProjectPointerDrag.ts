import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import type { Project } from "../projects/domain";

const DRAG_THRESHOLD = 5;
const UNCLASSIFIED_TARGET = "__unclassified__";

export interface FolderProjectDragState {
  project: Project | null;
  x: number;
  y: number;
  overFolderId: string | null | undefined;
  active: boolean;
}

const IDLE_STATE: FolderProjectDragState = {
  project: null,
  x: 0,
  y: 0,
  overFolderId: undefined,
  active: false
};

export function folderTargetAtPoint(
  x: number,
  y: number
): string | null | undefined {
  const target = document
    .elementFromPoint(x, y)
    ?.closest<HTMLElement>("[data-folder-drop-id]")
    ?.dataset.folderDropId;
  if (target === undefined) return undefined;
  return target === UNCLASSIFIED_TARGET ? null : target;
}

export function useFolderProjectPointerDrag(
  onDrop: (projectId: string, folderId: string | null) => void
) {
  const [dragState, setDragState] = useState<FolderProjectDragState>(IDLE_STATE);
  const cleanupRef = useRef<() => void>(() => undefined);
  const onDropRef = useRef(onDrop);
  const suppressClickRef = useRef(false);
  onDropRef.current = onDrop;

  useEffect(() => () => {
    cleanupRef.current();
    document.body.classList.remove("is-folder-project-dragging");
  }, []);

  const startDrag = (
    project: Project,
    event: ReactPointerEvent<HTMLElement>
  ) => {
    if (event.button !== 0 || (event.pointerType === "touch" && !event.isPrimary)) return;
    cleanupRef.current();
    suppressClickRef.current = false;
    const pointerId = event.pointerId;
    const startX = event.clientX;
    const startY = event.clientY;
    let active = false;

    const cleanup = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", finish);
      window.removeEventListener("pointercancel", cancel);
      document.body.classList.remove("is-folder-project-dragging");
      cleanupRef.current = () => undefined;
    };
    const move = (pointerEvent: PointerEvent) => {
      if (pointerEvent.pointerId !== pointerId) return;
      if (
        !active
        && Math.hypot(pointerEvent.clientX - startX, pointerEvent.clientY - startY)
          < DRAG_THRESHOLD
      ) return;
      if (!active) {
        active = true;
        document.body.classList.add("is-folder-project-dragging");
      }
      pointerEvent.preventDefault();
      setDragState({
        project,
        x: pointerEvent.clientX,
        y: pointerEvent.clientY,
        overFolderId: folderTargetAtPoint(pointerEvent.clientX, pointerEvent.clientY),
        active: true
      });
    };
    const finish = (pointerEvent: PointerEvent) => {
      if (pointerEvent.pointerId !== pointerId) return;
      const target = active
        ? folderTargetAtPoint(pointerEvent.clientX, pointerEvent.clientY)
        : undefined;
      cleanup();
      setDragState(IDLE_STATE);
      if (active) suppressClickRef.current = true;
      if (active && target !== undefined) onDropRef.current(project.id, target);
    };
    const cancel = (pointerEvent: PointerEvent) => {
      if (pointerEvent.pointerId !== pointerId) return;
      cleanup();
      setDragState(IDLE_STATE);
    };

    window.addEventListener("pointermove", move, { passive: false });
    window.addEventListener("pointerup", finish);
    window.addEventListener("pointercancel", cancel);
    cleanupRef.current = cleanup;
  };

  const consumeSuppressedClick = (): boolean => {
    if (!suppressClickRef.current) return false;
    suppressClickRef.current = false;
    return true;
  };

  return { dragState, startDrag, consumeSuppressedClick };
}
