import type { ProjectDragState } from "../useProjectPointerDrag";
import type { CSSProperties } from "react";

export function ProjectDragOverlay({
  state,
  animated
}: {
  state: ProjectDragState;
  animated: boolean;
}) {
  if (!state.active || !state.project) return null;
  return (
    <div
      className={[
        "project-drag-overlay",
        `project-drag-overlay--${state.project.color}`,
        state.overDate ? "is-over-date" : "",
        animated ? "is-animated" : ""
      ].filter(Boolean).join(" ")}
      style={{
        transform: `translate3d(${state.x + 14}px, ${state.y + 14}px, 0)`,
        "--project-color": state.project.customColor
      } as CSSProperties}
      aria-hidden="true"
    >
      <span className={`project-dot project-dot--${state.project.color}`} />
      <div>
        <strong>{state.project.name}</strong>
        <span>{state.overDate ? `安排到 ${state.overDate}` : "拖到日历日期"}</span>
      </div>
      <b>{state.project.currentProgress}%</b>
    </div>
  );
}
