import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { Project } from "./domain";
import { ProjectCard } from "./ProjectCard";

const project: Project = {
  id: "p",
  name: "点击查看详情",
  description: "详情说明",
  currentProgress: 20,
  progressMode: "average",
  progressSource: "work_tree",
  legacyProgress: 0,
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
  createdAt: "2026-07-01T00:00:00.000Z",
  updatedAt: "2026-07-01T00:00:00.000Z"
};

describe("ProjectCard details", () => {
  it("does not expand on hover and toggles by click or keyboard", async () => {
    const user = userEvent.setup();
    render(
      <ProjectCard
        project={project}
        animationsEnabled
        onEdit={vi.fn()}
        onArrange={vi.fn()}
        onHistory={vi.fn()}
        onResetProgress={vi.fn()}
        onPointerDragStart={vi.fn()}
      />
    );
    const card = screen.getByRole("button", { name: /点击查看详情/ });
    await user.hover(card);
    expect(card).toHaveAttribute("aria-expanded", "false");
    await user.click(card);
    expect(card).toHaveAttribute("aria-expanded", "true");
    await user.click(card);
    expect(card).toHaveAttribute("aria-expanded", "false");
    card.focus();
    await user.keyboard("{Enter}");
    expect(card).toHaveAttribute("aria-expanded", "true");
    await user.keyboard(" ");
    expect(card).toHaveAttribute("aria-expanded", "false");
  });
});
