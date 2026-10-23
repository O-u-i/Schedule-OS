import { afterEach, describe, expect, it } from "vitest";
import { agendaLink, agendaLocation } from "./agendaNavigation";

afterEach(() => { window.location.hash = ""; });

describe("one-time schedule links", () => {
  it("round-trips date and event identity across the two views", () => {
    window.location.hash = agendaLink("calendar", "2031-02-10", "sample-event");
    expect(agendaLocation("2026-01-01")).toEqual({ date: "2031-02-10", eventId: "sample-event" });
    expect(agendaLink("weekly", "2031-02-10", "sample event")).toBe("#/weekly?date=2031-02-10&event=sample+event");
  });
  it("rejects malformed and out-of-supported-range dates without losing the event id", () => {
    window.location.hash = "#/calendar?date=2031-02-30&event=event";
    expect(agendaLocation("2026-01-01")).toEqual({ date: "2026-01-01", eventId: "event" });
    window.location.hash = "#/calendar?date=0099-01-01";
    expect(agendaLocation("2026-01-01").date).toBe("2026-01-01");
  });
});
