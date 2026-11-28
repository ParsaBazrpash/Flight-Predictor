import { beforeEach, describe, expect, it, vi } from "vitest";
import { FlightNotCoveredError } from "@/lib/ports";
import { sampleFlight } from "../helpers";

const { findById, predict, record } = vi.hoisted(() => ({
  findById: vi.fn(),
  predict: vi.fn(),
  record: vi.fn(),
}));

vi.mock("@/lib/services", () => ({
  flights: { findById, search: vi.fn() },
  predictions: { predict },
  predictionLog: { record, accuracy: vi.fn() },
}));

import { predictFlight } from "@/lib/predict-flight";

const prediction = {
  predictionId: "p-1",
  flightId: "f-test",
  delayProbability: 0.2,
  explanation: {},
  modelVersion: "m",
  generatedAt: "2026-11-07T18:30:00.000Z",
  cached: false,
};

beforeEach(() => {
  findById.mockReset();
  predict.mockReset();
  record.mockReset();
});

describe("predictFlight", () => {
  it("returns the actual status of a flight that is not scheduled, and does not log", async () => {
    findById.mockResolvedValue(sampleFlight({ status: "departed" }));
    const outcome = await predictFlight("f-test");
    expect(outcome).toEqual({
      ok: true,
      flight: sampleFlight({ status: "departed" }),
      result: { kind: "actual", flightId: "f-test", status: "departed" },
    });
    expect(predict).not.toHaveBeenCalled();
    expect(record).not.toHaveBeenCalled();
  });

  it("logs every prediction it generates", async () => {
    findById.mockResolvedValue(sampleFlight());
    predict.mockResolvedValue(prediction);
    record.mockResolvedValue(undefined);
    const outcome = await predictFlight("f-test");
    expect(outcome.ok).toBe(true);
    if (outcome.ok) expect(outcome.result).toEqual({ kind: "prediction", prediction });
    expect(record).toHaveBeenCalledWith(prediction);
  });

  it("still returns the prediction when the log write fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    findById.mockResolvedValue(sampleFlight());
    predict.mockResolvedValue(prediction);
    record.mockRejectedValue(new Error("disk full"));
    const outcome = await predictFlight("f-test");
    expect(outcome.ok).toBe(true);
  });

  it("reports a missing flight", async () => {
    findById.mockResolvedValue(null);
    const outcome = await predictFlight("missing");
    expect(outcome).toMatchObject({ ok: false, code: "FLIGHT_NOT_FOUND", status: 404 });
  });

  it("hides a lookup failure", async () => {
    findById.mockRejectedValue(new Error("10.9.9.9 timed out"));
    const outcome = await predictFlight("f-test");
    expect(outcome).toMatchObject({
      ok: false,
      code: "UPSTREAM_UNAVAILABLE",
      status: 503,
      context: "predict.lookup",
    });
    if (!outcome.ok) expect(outcome.message).not.toContain("10.9.9.9");
  });

  it("passes through a flight the model does not cover", async () => {
    findById.mockResolvedValue(sampleFlight({ origin: "DAL" }));
    predict.mockRejectedValue(new FlightNotCoveredError("Predictions are only available for flights departing DFW."));
    const outcome = await predictFlight("f-test");
    expect(outcome).toMatchObject({
      ok: false,
      code: "PREDICTION_UNAVAILABLE",
      status: 404,
      message: "Predictions are only available for flights departing DFW.",
    });
  });

  it("hides a model outage", async () => {
    findById.mockResolvedValue(sampleFlight());
    predict.mockRejectedValue(new Error("model traceback"));
    const outcome = await predictFlight("f-test");
    expect(outcome).toMatchObject({
      ok: false,
      code: "PREDICTION_UNAVAILABLE",
      status: 503,
      context: "predict.generate",
    });
    if (!outcome.ok) expect(outcome.message).not.toContain("traceback");
  });
});
