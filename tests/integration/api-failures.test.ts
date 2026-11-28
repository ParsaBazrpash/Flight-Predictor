import { beforeEach, describe, expect, it, vi } from "vitest";
import { ForecastUnavailableError, UnsupportedSearchError } from "@/lib/ports";
import { get, postJson } from "../helpers";

const api = vi.hoisted(() => ({
  search: vi.fn(),
  findById: vi.fn(),
  predict: vi.fn(),
  record: vi.fn(),
  accuracy: vi.fn(),
  aggregate: vi.fn(),
  conditions: vi.fn(),
}));

vi.mock("@/lib/services", () => ({
  flights: { search: api.search, findById: api.findById },
  predictions: { predict: api.predict },
  predictionLog: { record: api.record, accuracy: api.accuracy },
  history: { aggregate: api.aggregate },
  weather: { conditions: api.conditions },
  assistant: null,
  assistantGuard: null,
}));

import { GET as accuracy } from "@/app/api/accuracy/route";
import { POST as search } from "@/app/api/flights/search/route";
import { POST as history } from "@/app/api/history/route";
import { POST as predict } from "@/app/api/predict/route";
import { GET as weather } from "@/app/api/weather/route";
import { sampleFlight } from "../helpers";

beforeEach(() => {
  Object.values(api).forEach((fn) => fn.mockReset());
});

describe("route failures", () => {
  it("hides a search outage and returns an unsupported search as validation", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    api.search.mockRejectedValueOnce(new Error("rapidapi key sk-live"));
    const down = await search(postJson("http://localhost/api/flights/search", { origin: "DFW" }));
    expect(down.status).toBe(503);
    expect(JSON.stringify(await down.json())).not.toContain("sk-live");

    api.search.mockRejectedValueOnce(new UnsupportedSearchError("Only domestic destinations are supported."));
    const unsupported = await search(postJson("http://localhost/api/flights/search", { destination: "LHR" }));
    expect(unsupported.status).toBe(400);
    expect(await unsupported.json()).toMatchObject({
      error: { code: "VALIDATION_ERROR", message: "Only domestic destinations are supported." },
    });
  });

  it("hides a prediction outage and a history outage", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    api.findById.mockRejectedValueOnce(new Error("postgres password"));
    const lookup = await predict(postJson("http://localhost/api/predict", { flightId: "f-1" }));
    expect(lookup.status).toBe(503);
    expect(JSON.stringify(await lookup.json())).not.toContain("password");

    api.findById.mockResolvedValueOnce(sampleFlight());
    api.predict.mockRejectedValueOnce(new Error("model exploded"));
    const model = await predict(postJson("http://localhost/api/predict", { flightId: "f-1" }));
    expect(model.status).toBe(503);
    expect(await model.json()).toMatchObject({
      error: { code: "PREDICTION_UNAVAILABLE", message: "Predictions are temporarily unavailable." },
    });

    api.aggregate.mockRejectedValueOnce(new Error("warehouse host"));
    const trends = await history(postJson("http://localhost/api/history", { origin: "DFW" }));
    expect(trends.status).toBe(503);
    expect(JSON.stringify(await trends.json())).not.toContain("warehouse");
  });

  it("hides an accuracy outage", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    api.accuracy.mockRejectedValueOnce(new Error("table missing"));
    const response = await accuracy(get("http://localhost/api/accuracy"));
    expect(response.status).toBe(503);
    expect(JSON.stringify(await response.json())).not.toContain("table");
  });

  it("maps weather results, a missing report, and a forecast window", async () => {
    const report = {
      airport: "DFW",
      kind: "current",
      place: "Dallas",
      condition: "clear",
      description: "Sunny",
      isDaytime: true,
      temperatureF: 70,
      temperatureC: 21,
      windMph: 5,
      windDirection: "N",
      windDegree: 0,
      visibilityMiles: 10,
      humidityPercent: 30,
      time: "2026-11-28T18:00:00.000Z",
    };
    api.conditions.mockResolvedValueOnce(report);
    const ok = await weather(get("http://localhost/api/weather?airport=dfw"));
    expect(ok.status).toBe(200);
    expect(ok.headers.get("Cache-Control")).toBe("public, max-age=300");
    expect(await ok.json()).toEqual({ weather: report });
    expect(api.conditions).toHaveBeenCalledWith("DFW", undefined);

    api.conditions.mockResolvedValueOnce(null);
    const missing = await weather(get("http://localhost/api/weather?airport=DFW"));
    expect(missing.status).toBe(404);

    api.conditions.mockRejectedValueOnce(new ForecastUnavailableError("Forecast not available yet."));
    const later = await weather(
      get("http://localhost/api/weather?airport=DFW&at=2026-12-20T18:00:00.000Z"),
    );
    expect(later.status).toBe(404);
    expect(await later.json()).toMatchObject({
      error: { code: "FORECAST_OUT_OF_RANGE", message: "Forecast not available yet." },
    });

    vi.spyOn(console, "error").mockImplementation(() => {});
    api.conditions.mockRejectedValueOnce(new Error("provider body"));
    const down = await weather(get("http://localhost/api/weather?airport=DFW"));
    expect(down.status).toBe(503);
    expect(JSON.stringify(await down.json())).not.toContain("provider body");
  });
});
