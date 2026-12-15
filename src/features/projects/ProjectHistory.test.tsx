import { act, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import type { Project } from "./domain";
import { ProjectHistory } from "./ProjectHistory";
import { projectService, type ProgressHistoryEntry } from "./projectService";

vi.mock("./projectService", () => ({ projectService: { listHistory: vi.fn() } }));

it("never displays a late history response under another project", async () => {
  const entry = { id: "h", scheduleId: "s", scheduledDate: "2026-01-01", recordedAt: "2026-01-01T10:00:00Z" };
  let finish!: (history: ProgressHistoryEntry[]) => void;
  vi.mocked(projectService.listHistory)
    .mockReturnValueOnce(new Promise(resolve => { finish = resolve; }))
    .mockResolvedValueOnce([{ ...entry, progress: 20 }]);
  const history = (id: string) => <ProjectHistory project={{ id, name: id } as Project} onClose={vi.fn()} />;
  const view = render(history("first"));
  view.rerender(history("second"));
  expect(await screen.findByText("20%")).toBeVisible();
  await act(async () => finish([{ ...entry, progress: 70 }]));
  expect(screen.queryByText("70%")).not.toBeInTheDocument();
  expect(screen.getByText("20%")).toBeVisible();
});
