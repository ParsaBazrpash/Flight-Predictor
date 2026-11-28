import { afterEach, describe, expect, it, vi } from "vitest";
import { createWeatherApi } from "@/lib/adapters/weatherapi";
import { UpstreamError } from "@/lib/adapters/fetch-with-retry";
import { ForecastUnavailableError } from "@/lib/ports";
import { jsonResponse } from "../helpers";

const KEY = "super-secret-weather-key";

function reading(over: Record<string, unknown> = {}) {
  return {
    temp_c: 20,
    temp_f: 68,
    is_day: 1,
    condition: { text: " Sunny ", code: 1000 },
    wind_mph: 10,
    wind_degree: 180,
    wind_dir: "S",
    gust_mph: 10,
    vis_miles: 10,
    humidity: 40,
    ...over,
  };
}

function body(over: Record<string, unknown> = {}) {
  return {
    location: { name: "Dallas", country: "United States of America" },
    current: { ...reading(), last_updated_epoch: 1_700_000_000 },
    forecast: { forecastday: [{ hour: [] }] },
    ...over,
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("WeatherAPI adapter", () => {
  it("maps current US conditions and hides a gust that does not exceed the wind", async () => {
    const fetchMock = vi.fn(async (url: string) => {
      void url;
      return jsonResponse(body());
    });
    vi.stubGlobal("fetch", fetchMock);
    const weather = createWeatherApi(KEY);
    const current = await weather.conditions("DFW");
    expect(current).toMatchObject({
      airport: "DFW",
      kind: "current",
      place: "Dallas",
      condition: "clear",
      description: "Sunny",
      isDaytime: true,
      temperatureF: 68,
      windDirection: "S",
      time: new Date(1_700_000_000 * 1000).toISOString(),
    });
    expect(current?.windGustMph).toBeUndefined();
    expect(decodeURIComponent(String(fetchMock.mock.calls[0]?.[0]))).toContain("iata:DFW");
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain(KEY);

    await weather.conditions("DFW");
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it("shows a gust only when it is stronger than the sustained wind", async () => {
    vi.stubGlobal("fetch", async () => jsonResponse(body({ current: { ...reading({ gust_mph: 21 }), last_updated_epoch: 1_700_000_000 } })));
    const weather = await createWeatherApi(KEY).conditions("DFW");
    expect(weather?.windGustMph).toBe(21);
  });

  it("uses the forecast hour that contains the requested time", async () => {
    const at = new Date(Date.now() + 26 * 60 * 60 * 1000);
    const epoch = Math.floor(at.getTime() / 3_600_000) * 3_600;
    vi.stubGlobal("fetch", async () =>
      jsonResponse(
        body({
          forecast: {
            forecastday: [
              {
                hour: [
                  {
                    ...reading({ condition: { text: "Light rain", code: 1183 }, temp_f: 55 }),
                    time_epoch: epoch,
                  },
                ],
              },
            ],
          },
        }),
      ),
    );
    const weather = await createWeatherApi(KEY).conditions("ORD", at);
    expect(weather).toMatchObject({
      airport: "ORD",
      kind: "forecast",
      condition: "rain",
      description: "Light rain",
      temperatureF: 55,
    });
  });

  it("treats a time near now as current conditions", async () => {
    vi.stubGlobal("fetch", async () => jsonResponse(body()));
    const weather = await createWeatherApi(KEY).conditions("DFW", new Date(Date.now() + 20 * 60_000));
    expect(weather?.kind).toBe("current");
  });

  it("reports a time past the forecast window", async () => {
    vi.stubGlobal("fetch", async () => jsonResponse(body()));
    const weather = createWeatherApi(KEY);
    await expect(
      weather.conditions("DFW", new Date(Date.now() + 10 * 24 * 60 * 60 * 1000)),
    ).rejects.toBeInstanceOf(
      ForecastUnavailableError,
    );
  });

  it("returns null when the airport is not in the United States", async () => {
    vi.stubGlobal(
      "fetch",
      async () => jsonResponse(body({ location: { name: "London", country: "United Kingdom" } })),
    );
    expect(await createWeatherApi(KEY).conditions("LHR")).toBeNull();
  });

  it("caches a missing location and does not retry it", async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ error: { code: 1006 } }, 400));
    vi.stubGlobal("fetch", fetchMock);
    const weather = createWeatherApi(KEY);
    expect(await weather.conditions("ZZZ")).toBeNull();
    expect(await weather.conditions("ZZZ")).toBeNull();
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it("hides the provider key when the request fails", async () => {
    vi.stubGlobal("fetch", async () => jsonResponse({ error: "down" }, 503));
    const weather = createWeatherApi(KEY);
    try {
      await weather.conditions("DFW");
      expect.unreachable();
    } catch (cause) {
      expect(cause).toBeInstanceOf(UpstreamError);
      expect(String(cause)).not.toContain(KEY);
      expect(String(cause)).toMatch(/WeatherAPI/);
    }
  });

  it("rejects a body that is not JSON", async () => {
    vi.stubGlobal("fetch", async () => new Response("nope", { status: 200 }));
    await expect(createWeatherApi(KEY).conditions("DFW")).rejects.toThrow(/unreadable/);
  });

  it("returns null when the reading is missing fields the contract requires", async () => {
    vi.stubGlobal("fetch", async () =>
      jsonResponse(
        body({
          current: { last_updated_epoch: 1_700_000_000, condition: { text: "Sunny", code: 1000 } },
        }),
      ),
    );
    expect(await createWeatherApi(KEY).conditions("DFW")).toBeNull();
  });
});
