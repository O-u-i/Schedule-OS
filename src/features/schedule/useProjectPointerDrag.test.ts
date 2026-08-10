import { act, renderHook } from "@testing-library/react";
import type { PointerEvent as ReactPointerEvent } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Project } from "../projects/domain";
import { scheduleDateAtPoint, useProjectPointerDrag } from "./useProjectPointerDrag";

const project: Project = {
  id: "project",
  name: "拖动测试",
  description: "",
  currentProgress: 20,
  progressMode: "average",
  progressSource: "legacy",
  legacyProgress: 20,
  status: "active",
  color: "ocean",
  customColor: "#3778d4",
  projectType: "long_term",
  recurrenceKind: null,
  recurrenceValue: null,
  recurrenceStartDate: null,
  recurrenceEndDate: null,
  recurrenceCount: null,
  recurrenceTrackingMode: "node",
  scheduledDays: 0,
  submittedDays: 0,
  averageActualIncrease: null,
  averageTargetVariance: null,
  archivedAt: null,
  nextScheduleDate: null,
  nextTargetProgress: null,
  createdAt: "2026-07-27T00:00:00.000Z",
  updatedAt: "2026-07-27T00:00:00.000Z"
};

function mockElementFromPoint(element: Element) {
  Object.defineProperty(document, "elementFromPoint", {
    configurable: true,
    value: vi.fn(() => element)
  });
}

function dispatchPointer(
  type: "pointermove" | "pointerup",
  values: { pointerId: number; clientX: number; clientY: number }
) {
  const event = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperties(event, {
    pointerId: { value: values.pointerId },
    clientX: { value: values.clientX },
    clientY: { value: values.clientY }
  });
  window.dispatchEvent(event);
}

describe("project pointer drag", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    document.body.innerHTML = "";
  });

  it("finds a calendar date through nested elements", () => {
    const date = document.createElement("div");
    date.dataset.scheduleDate = "2026-07-27";
    const child = document.createElement("span");
    date.append(child);
    document.body.append(date);
    mockElementFromPoint(child);
    expect(scheduleDateAtPoint(20, 20)).toBe("2026-07-27");
  });

  it("starts after a movement threshold and drops on the detected date", () => {
    const date = document.createElement("div");
    date.dataset.scheduleDate = "2026-07-28";
    document.body.append(date);
    mockElementFromPoint(date);
    const onDrop = vi.fn();
    const { result } = renderHook(() => useProjectPointerDrag(onDrop));
    const target = document.createElement("div");
    document.body.append(target);

    act(() => {
      result.current.startDrag(project, {
        button: 0,
        pointerType: "mouse",
        isPrimary: true,
        target,
        pointerId: 7,
        clientX: 0,
        clientY: 0
      } as unknown as ReactPointerEvent<HTMLElement>);
    });

    act(() => {
      dispatchPointer("pointermove", {
        pointerId: 7,
        clientX: 12,
        clientY: 12
      });
    });
    expect(result.current.dragState.active).toBe(true);
    expect(result.current.dragState.overDate).toBe("2026-07-28");

    act(() => {
      dispatchPointer("pointerup", {
        pointerId: 7,
        clientX: 12,
        clientY: 12
      });
    });
    expect(onDrop).toHaveBeenCalledWith(project, "2026-07-28");
    expect(result.current.dragState.active).toBe(false);
  });
});
