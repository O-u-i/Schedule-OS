import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { Task } from "./domain";
import { TaskCard } from "./TaskCard";

const task: Task = {
  id: "task-1",
  title: "编写验收标准",
  description: "让完成条件清晰可验证",
  taskDate: "2026-07-27",
  startTime: "09:00",
  endTime: "10:00",
  status: "in_progress",
  progress: 45,
  projectId: "project-1",
  projectName: "Schedule OS",
  createdAt: "2026-07-27T00:00:00.000Z",
  updatedAt: "2026-07-27T00:00:00.000Z"
};

describe("TaskCard", () => {
  it("shows task schedule, project and progress", () => {
    render(
      <TaskCard
        task={task}
        onEdit={vi.fn()}
        onComplete={vi.fn()}
        onDelete={vi.fn()}
      />
    );
    expect(screen.getByText("编写验收标准")).toBeInTheDocument();
    expect(screen.getByText("09:00–10:00")).toBeInTheDocument();
    expect(screen.getByText("Schedule OS")).toBeInTheDocument();
    expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "45");
  });

  it("reports complete and delete actions", async () => {
    const user = userEvent.setup();
    const onComplete = vi.fn();
    const onDelete = vi.fn();
    render(
      <TaskCard
        task={task}
        onEdit={vi.fn()}
        onComplete={onComplete}
        onDelete={onDelete}
      />
    );
    await user.click(screen.getByRole("button", { name: "标记任务完成" }));
    await user.click(screen.getByRole("button", { name: "删除" }));
    expect(onComplete).toHaveBeenCalledWith(task);
    expect(onDelete).toHaveBeenCalledWith(task);
  });
});

