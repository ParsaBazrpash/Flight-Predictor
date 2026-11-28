import { describe, expect, it } from "vitest";
import { dfwDate, scheduleCounts } from "@/lib/schedule-counts";
import { sampleFlight } from "../helpers";

describe("dfwDate", () => {
  it("uses the calendar date at Dallas, including just before midnight local", () => {
    // 23:30 CST on Nov 7 is 05:30 UTC on Nov 8.
    expect(dfwDate("2026-11-08T05:30:00.000Z")).toBe("2026-11-07");
    // 00:30 CST on Nov 8.
    expect(dfwDate("2026-11-08T06:30:00.000Z")).toBe("2026-11-08");
  });
});

describe("scheduleCounts", () => {
  const noon = sampleFlight();
  const sameHour = sampleFlight({ id: "same", flightNumber: "UA100" });
  const later = sampleFlight({
    id: "later",
    flightNumber: "DL50",
    scheduledDeparture: "2026-11-07T20:15:00.000Z",
  });
  const nextLocalDay = sampleFlight({
    id: "next",
    flightNumber: "AA50",
    scheduledDeparture: "2026-11-08T18:30:00.000Z",
  });
  const regional = sampleFlight({ id: "regional", flightNumber: "9E88" });
  const untrained = sampleFlight({ id: "southwest", flightNumber: "WN100" });

  it("counts training carriers on the local day, and lists the local hour", () => {
    const counts = scheduleCounts(
      [noon, sameHour, later, nextLocalDay, regional, untrained],
      noon.scheduledDeparture,
    );
    expect(counts.departuresSameDay).toBe(4);
    expect(counts.sameHourFlightNumbers.sort()).toEqual(["9E88", "AA1234", "UA100"]);
  });

  it("returns empty counts when nothing shares the local day", () => {
    expect(scheduleCounts([nextLocalDay], noon.scheduledDeparture)).toEqual({
      departuresSameDay: 0,
      sameHourFlightNumbers: [],
    });
  });
});
