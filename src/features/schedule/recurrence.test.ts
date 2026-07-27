import { describe, expect, it } from "vitest";
import { recurringDates } from "./recurrence";

describe("recurring dates", () => {
  it("creates weekly weekday occurrences", () => {
    expect(recurringDates(
      { projectId: "p", kind: "weekly", value: 1, startDate: "2026-07-01" },
      "2026-07-01",
      "2026-07-15"
    )).toEqual(["2026-07-06", "2026-07-13"]);
  });

  it("creates monthly day occurrences and skips missing dates", () => {
    expect(recurringDates(
      { projectId: "p", kind: "monthly", value: 31, startDate: "2026-02-01" },
      "2026-02-01",
      "2026-04-30"
    )).toEqual(["2026-03-31"]);
  });

  it("creates interval occurrences from the selected anchor", () => {
    expect(recurringDates(
      { projectId: "p", kind: "interval", value: 3, startDate: "2026-07-02" },
      "2026-07-01",
      "2026-07-10"
    )).toEqual(["2026-07-02", "2026-07-05", "2026-07-08"]);
  });

  it("stops by occurrence count", () => {
    expect(recurringDates(
      {
        projectId: "p",
        kind: "weekly",
        value: 1,
        startDate: "2026-07-01",
        count: 2
      },
      "2026-07-01",
      "2026-08-31"
    )).toEqual(["2026-07-06", "2026-07-13"]);
  });

  it("stops by the inclusive end date", () => {
    expect(recurringDates(
      {
        projectId: "p",
        kind: "interval",
        value: 2,
        startDate: "2026-07-01",
        endDate: "2026-07-05"
      },
      "2026-07-01",
      "2026-07-31"
    )).toEqual(["2026-07-01", "2026-07-03", "2026-07-05"]);
  });
});
