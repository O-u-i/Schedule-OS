import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { PeekRating } from "./PeekRating";

describe("PeekRating", () => {
  it("defaults to zero, accepts a personal score, and can reset it with Backspace", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    const { rerender } = render(<PeekRating ariaLabel="Project rating" value={0} onChange={onChange} />);
    const group = screen.getByRole("radiogroup", { name: "Project rating" });
    expect(group.querySelectorAll('[aria-checked="true"]')).toHaveLength(0);

    await user.click(screen.getByRole("radio", { name: "4/5" }));
    expect(onChange).toHaveBeenLastCalledWith(4);
    rerender(<PeekRating ariaLabel="Project rating" value={4} onChange={onChange} />);
    const selected = screen.getByRole("radio", { name: "4/5" });
    expect(selected).toHaveAttribute("aria-checked", "true");
    selected.focus();
    fireEvent.keyDown(selected, { key: "Backspace" });
    expect(onChange).toHaveBeenLastCalledWith(0);
  });
});
