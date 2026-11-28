// @vitest-environment jsdom
import "../dom";
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { WeatherPanel } from "@/components/weather-panel";
import { jsonResponse } from "../helpers";

const weather = {
  airport: "DFW",
  kind: "current" as const,
  place: "Dallas",
  condition: "clear" as const,
  description: "Sunny",
  isDaytime: true,
  temperatureF: 70,
  temperatureC: 21,
  windMph: 8,
  windDirection: "S",
  windDegree: 180,
  visibilityMiles: 10,
  humidityPercent: 40,
  time: "2026-11-28T18:00:00.000Z",
};

describe("WeatherPanel", () => {
  it("shows the report it was given", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse({ weather })));
    render(<WeatherPanel origin="DFW" destination={null} />);
    expect(await screen.findByText("Sunny")).toBeTruthy();
    expect(screen.getByText("70°F")).toBeTruthy();
    expect(screen.getByText(/Search for a flight/)).toBeTruthy();
  });

  it("shows the safe unavailable message", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        jsonResponse(
          { error: { code: "WEATHER_UNAVAILABLE", message: "Weather is not available right now." } },
          503,
        ),
      ),
    );
    render(<WeatherPanel origin="DFW" destination="ORD" />);
    expect(await screen.findAllByText("Weather is not available right now.")).toHaveLength(2);
  });

  it("falls back to current conditions when the flight is outside the forecast", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes("at=")) {
          return jsonResponse(
            { error: { code: "FORECAST_OUT_OF_RANGE", message: "Forecast not available yet" } },
            404,
          );
        }
        return jsonResponse({ weather });
      }),
    );
    render(
      <WeatherPanel
        origin="DFW"
        destination={null}
        departureTime="2026-12-20T18:00:00.000Z"
      />,
    );
    expect(await screen.findByText("Sunny")).toBeTruthy();
    expect(screen.getByText(/Today/)).toBeTruthy();
  });
});
