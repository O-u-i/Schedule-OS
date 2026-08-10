import { act, renderHook } from "@testing-library/react";
import type { PointerEvent as ReactPointerEvent } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Project } from "../projects/domain";
import {
  folderTargetAtPoint,
  useFolderProjectPointerDrag
} from "./useFolderProjectPointerDrag";

const project: Project = {
  id: "project",
  name: "拖入文件夹",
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
  createdAt: "",
  updatedAt: ""
};

function pointAt(element: Element) {
  Object.defineProperty(document, "elementFromPoint", {
    configurable: true,
    value: vi.fn(() => element)
  });
}

function dispatchPointer(
  type: "pointermove" | "pointerup",
  pointerId: number,
  clientX: number,
  clientY: number
) {
  const event = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperties(event, {
    pointerId: { value: pointerId },
    clientX: { value: clientX },
    clientY: { value: clientY }
  });
  window.dispatchEvent(event);
}

describe("folder project pointer drag", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    document.body.innerHTML = "";
  });

  it("finds folder and unclassified targets through nested elements", () => {
    const folder = document.createElement("div");
    folder.dataset.folderDropId = "folder-a";
    const child = document.createElement("span");
    folder.append(child);
    document.body.append(folder);
    pointAt(child);
    expect(folderTargetAtPoint(10, 10)).toBe("folder-a");

    folder.dataset.folderDropId = "__unclassified__";
    expect(folderTargetAtPoint(10, 10)).toBeNull();
  });

  it("drops after the movement threshold and suppresses the following click", () => {
    const folder = document.createElement("div");
    folder.dataset.folderDropId = "folder-a";
    document.body.append(folder);
    pointAt(folder);
    const onDrop = vi.fn();
    const { result } = renderHook(() => useFolderProjectPointerDrag(onDrop));
    const source = document.createElement("button");

    act(() => {
      result.current.startDrag(project, {
        button: 0,
        pointerType: "mouse",
        isPrimary: true,
        pointerId: 3,
        clientX: 0,
        clientY: 0,
        target: source
      } as unknown as ReactPointerEvent<HTMLElement>);
      dispatchPointer("pointermove", 3, 12, 12);
    });
    expect(result.current.dragState.active).toBe(true);
    expect(result.current.dragState.overFolderId).toBe("folder-a");

    act(() => dispatchPointer("pointerup", 3, 12, 12));
    expect(onDrop).toHaveBeenCalledWith("project", "folder-a");
    expect(result.current.consumeSuppressedClick()).toBe(true);
    expect(result.current.consumeSuppressedClick()).toBe(false);
  });
});
