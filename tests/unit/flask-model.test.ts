import { afterEach, describe, expect, it, vi } from "vitest";
import { createDayListings, createFlaskModel } from "@/lib/adapters/flask-model";
import { FlightNotCoveredError, type FlightRepository } from "@/lib/ports";
import { jsonResponse, sampleFlight } from "../helpers";

const modelBody = {
  delayProbability: 0.42,
  modelVersion: "dfw-delay15-refined-2",
  generatedAt: "2026-11-07T18:30:00.000Z",
  weatherReading: null,
  features: { carrier: "AA", distance_miles: 802, weather_temp_c: null },
};

function repository(search: FlightRepository["search"]): FlightRepository {
  return { search, findById: async () => null };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("createDayListings", () => {
  it("shares one listing for a date and drops an empty or failed one", async () => {
    const search = vi
      .fn()
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([sampleFlight()])
      .mockRejectedValueOnce(new Error("quota"))
      .mockResolvedValueOnce([sampleFlight()]);
    const listings = createDayListings(repository(search));

    expect(await listings("2026-11-07")).toEqual([]);
    expect(await listings("2026-11-07")).toHaveLength(1);
    const cached = listings("2026-11-07");
    expect(listings("2026-11-07")).toBe(cached);
    await cached;

    await expect(listings("2026-11-08")).rejects.toThrow(/quota/);
    expect(await listings("2026-11-08")).toHaveLength(1);
    expect(search).toHaveBeenCalledTimes(4);
  });
});

describe("createFlaskModel", () => {
  it("refuses an origin the model was not trained on", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const model = createFlaskModel("http://model.test", async () => [sampleFlight()], null);
    await expect(model.predict(sampleFlight({ origin: "DAL" }))).rejects.toBeInstanceOf(
      FlightNotCoveredError,
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("sends schedule counts and returns only what the model returned", async () => {
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      void url;
      void init;
      return jsonResponse(modelBody);
    });
    vi.stubGlobal("fetch", fetchMock);
    const listing = [
      sampleFlight(),
      sampleFlight({ id: "same", flightNumber: "UA100" }),
      sampleFlight({ id: "southwest", flightNumber: "WN100" }),
    ];
    const weather = { forecast: vi.fn(async () => ({ forecast: true })) };
    const model = createFlaskModel("http://model.test", async () => listing, weather);
    const prediction = await model.predict(sampleFlight());

    expect(prediction).toMatchObject({
      flightId: "f-test",
      delayProbability: 0.42,
      explanation: {},
      modelVersion: "dfw-delay15-refined-2",
      inputs: modelBody.features,
      cached: false,
    });
    expect(prediction.cancellationProbability).toBeUndefined();
    expect(prediction.diversionProbability).toBeUndefined();
    expect(prediction.weatherReading).toBeUndefined();
    expect(prediction.explanation.factors).toBeUndefined();

    const sent = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body));
    expect(sent.flight.origin).toBe("DFW");
    expect(sent.weather).toEqual({ forecast: true });
    expect(sent.schedule.departuresSameDay).toBe(2);
    expect(sent.schedule.sameHourFlightNumbers.sort()).toEqual(["AA1234", "UA100"]);
    expect(String(fetchMock.mock.calls[0]?.[0])).toBe("http://model.test/predict");
  });

  it("still predicts when the schedule and the forecast cannot be loaded", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      void url;
      void init;
      return jsonResponse(modelBody);
    });
    vi.stubGlobal("fetch", fetchMock);
    const model = createFlaskModel(
      "http://model.test/",
      async () => [],
      { forecast: async () => Promise.reject(new Error("weather down")) },
    );
    const prediction = await model.predict(sampleFlight());
    expect(prediction.delayProbability).toBe(0.42);
    const sent = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body));
    expect(sent.schedule).toBeNull();
    expect(sent.weather).toBeNull();
  });

  it("keeps a weather reading the service actually returned", async () => {
    const reading = {
      kind: "forecast",
      time: "2026-11-07T18:00:00.000Z",
      conditionCode: 1000,
      conditionText: "Clear",
      windKph: 10,
      windDegree: 180,
    };
    vi.stubGlobal("fetch", async () => jsonResponse({ ...modelBody, weatherReading: reading }));
    const model = createFlaskModel("http://model.test", async () => [sampleFlight()], null);
    const prediction = await model.predict(sampleFlight());
    expect(prediction.weatherReading).toEqual(reading);
  });

  it("does not invent a prediction when the service response is unusable", async () => {
    vi.stubGlobal("fetch", async () => jsonResponse({ delayProbability: 2 }));
    const model = createFlaskModel("http://model.test", async () => [sampleFlight()], null);
    await expect(model.predict(sampleFlight())).rejects.toThrow();
  });
});
