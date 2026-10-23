import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { SpringCheck } from "./SpringCheck";

describe("SpringCheck", () => {
  it("displays completion state and supports an explicit writable mode", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    const { rerender } = render(<SpringCheck label="Morning run" checked readOnly />);
    const readOnly = screen.getByRole("checkbox", { name: "Morning run" });
    expect(readOnly).toHaveAttribute("aria-checked", "true");
    expect(readOnly).toBeDisabled();

    rerender(<SpringCheck label="Morning run" checked={false} onChange={onChange} />);
    await user.click(screen.getByRole("checkbox", { name: "Morning run" }));
    expect(onChange).toHaveBeenCalledWith(true);
  });
});
