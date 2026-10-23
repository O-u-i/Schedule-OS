import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { Project } from "./domain";
import { ProjectForm } from "./ProjectForm";

vi.mock("./projectService", () => ({ projectService: { save: vi.fn(), archive: vi.fn() } }));

describe("ProjectForm project actions", () => {
  it("does not expose archiving outside the planning outline", () => {
    render(
      <ProjectForm
        project={{ id: "project-1", name: "项目", status: "active" } as Project}
        onClose={() => undefined}
        onSaved={() => undefined}
      />
    );

    expect(screen.getByRole("button", { name: "保存项目" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "归档项目" })).not.toBeInTheDocument();
  });
});
