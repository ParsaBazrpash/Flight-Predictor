import { describe, expect, it } from "vitest";
import {
  mockFlights,
  mockHistory,
  mockPredictionLog,
  mockPredictions,
} from "@/lib/adapters/mock";
import { Prediction, type Flight } from "@/lib/contracts";
import { dfwDate } from "@/lib/schedule-counts";

describe("mock flights", () => {
  it("filters by flight number, route, and the Dallas date", async () => {
    const all = await mockFlights.search({ origin: "DFW" });
    expect(all.map((flight) => flight.flightNumber).sort()).toEqual(["AA1234", "DL456", "UA890"]);

    const byNumber = await mockFlights.search({ flightNumber: "DL456" });
    expect(byNumber).toHaveLength(1);
    expect(byNumber[0]?.status).toBe("departed");

    const dated = await mockFlights.search({
      destination: "ORD",
      date: dfwDate(all.find((flight) => flight.flightNumber === "AA1234")!.scheduledDeparture),
    });
    expect(dated.map((flight) => flight.flightNumber)).toEqual(["AA1234"]);

    expect(await mockFlights.search({ destination: "XXX" })).toEqual([]);
    expect(await mockFlights.findById("f-1")).toMatchObject({ flightNumber: "AA1234" });
    expect(await mockFlights.findById("missing")).toBeNull();
  });
});

describe("mock predictions", () => {
  it("is stable for a flight id and records every prediction", async () => {
    const flight = (await mockFlights.findById("f-1")) as Flight;
    const first = await mockPredictions.predict(flight);
    const second = await mockPredictions.predict(flight);
    expect(Prediction.safeParse(first).success).toBe(true);
    expect(first.delayProbability).toBe(second.delayProbability);
    expect(first.delayProbability).toBe(0.66);
    expect(first.modelVersion).toBe("mock-0.0.0");
    expect(first.explanation.factors?.length).toBeGreaterThan(0);

    const before = await mockPredictionLog.accuracy();
    await mockPredictionLog.record(first);
    const after = await mockPredictionLog.accuracy();
    expect(after.pending).toBe(before.pending + 1);
    expect(after.evaluatedPredictions).toBe(0);
    expect(after.delayErrorRate).toBeUndefined();
  });
});

describe("mock history", () => {
  it("returns a non-empty trend series", async () => {
    const history = await mockHistory.aggregate({ origin: "DFW" });
    expect(history.sampleSize).toBeGreaterThan(0);
    expect(history.series.length).toBeGreaterThan(1);
    expect(history.series.map((point) => point.period)).toEqual(
      [...history.series.map((point) => point.period)].sort(),
    );
  });
});
