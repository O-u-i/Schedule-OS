import { describe, expect, it } from "vitest";
import { recurringDates } from "./recurrence";

describe("recurring dates", () => {
  it("counts Sundays before the requested range toward the recurrence limit", () => {
    expect(recurringDates(
      { projectId: "p", kind: "weekly", value: 7, startDate: "2026-12-27", count: 3 },
      "2027-01-01", "2027-02-01"
    )).toEqual(["2027-01-03", "2027-01-10"]);
  });

  it("skips nonexistent month days without counting them or losing the following month", () => {
    expect(recurringDates(
      { projectId: "p", kind: "monthly", value: 29, startDate: "2027-01-30", count: 12 },
      "2028-01-01", "2028-06-01"
    )).toEqual(["2028-01-29", "2028-02-29"]);
    expect(recurringDates(
      { projectId: "p", kind: "monthly", value: 31, startDate: "2028-01-31", count: 3 },
      "2028-01-31", "2028-08-31"
    )).toEqual(["2028-01-31", "2028-03-31", "2028-05-31"]);
  });

  it("does not step through invalid recurrence intervals", () => {
    for (const value of [0, -1, 0.5]) {
      expect(recurringDates(
        { projectId: "p", kind: "interval", value, startDate: "2026-07-01" },
        "2026-07-01", "2026-07-03"
      )).toEqual([]);
    }
  });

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
