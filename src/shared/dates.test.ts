import { describe, expect, it } from "vitest";
import { monthGrid, startOfWeek, toLocalDateKey, weekRange } from "./dates";

describe("week date helpers", () => {
  it("uses Monday as the first day of the week", () => {
    expect(toLocalDateKey(startOfWeek(new Date(2026, 6, 26)))).toBe("2026-07-20");
    expect(toLocalDateKey(startOfWeek(new Date(2026, 6, 27)))).toBe("2026-07-27");
  });

  it("handles a week crossing year boundaries", () => {
    expect(weekRange(new Date(2026, 0, 1))).toEqual({
      start: "2025-12-29",
      end: "2026-01-04",
      days: [
        "2025-12-29",
        "2025-12-30",
        "2025-12-31",
        "2026-01-01",
        "2026-01-02",
        "2026-01-03",
        "2026-01-04"
      ]
    });
  });

  it("builds a stable six-week month grid across year boundaries", () => {
    const range = monthGrid(new Date(2026, 11, 15));
    expect(range.monthKey).toBe("2026-12");
    expect(range.days).toHaveLength(42);
    expect(range.start).toBe("2026-11-30");
    expect(range.end).toBe("2027-01-10");
  });
});
