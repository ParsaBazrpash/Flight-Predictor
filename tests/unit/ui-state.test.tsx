// @vitest-environment jsdom
import "../dom";
import { act, render, renderHook, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { GivenInputs, ModelInputList } from "@/components/model-inputs";
import { LookupStateProvider, useLookup } from "@/components/lookup-state";
import { sampleFlight } from "../helpers";

describe("GivenInputs", () => {
  it("describes known inputs and leaves blanks out", () => {
    render(
      <GivenInputs
        inputs={{
          carrier: "AA",
          distance_miles: null,
          weather_temp_c: 0,
          weather_wind_speed_mps: 0,
          weather_precip_rate_mm_per_h: 0,
          sched_departures_same_day: 812,
        }}
        reading={undefined}
        flight={sampleFlight()}
      />,
    );
    expect(screen.getByText("American")).toBeTruthy();
    expect(screen.getByText("Calm")).toBeTruthy();
    expect(screen.getByText("32°F")).toBeTruthy();
    expect(screen.getByText("None")).toBeTruthy();
    expect(screen.getByText("DFW → ORD")).toBeTruthy();
    expect(screen.queryByText("Distance")).toBeNull();
    expect(screen.queryByText("Contributing factors")).toBeNull();
  });
});

describe("ModelInputList", () => {
  it("shows a blank input as unavailable and keeps the model's name", () => {
    render(<ModelInputList inputs={{ carrier: "MQ", distance_miles: null, weather_temp_c: 21.26 }} />);
    expect(screen.getByText("carrier")).toBeTruthy();
    expect(screen.getByText("MQ")).toBeTruthy();
    expect(screen.getByText("Not available")).toBeTruthy();
    expect(screen.getByText("21.26")).toBeTruthy();
  });
});

describe("lookup state", () => {
  it("requires the provider", () => {
    expect(() => renderHook(() => useLookup())).toThrow(/LookupStateProvider/);
  });

  it("keeps a lookup and lets a newer request supersede it", () => {
    const { result } = renderHook(() => useLookup(), { wrapper: LookupStateProvider });
    let first = 0;
    let second = 0;
    act(() => {
      first = result.current.nextRequest();
      second = result.current.nextRequest();
    });
    expect(result.current.isCurrent(first)).toBe(false);
    expect(result.current.isCurrent(second)).toBe(true);

    const flight = sampleFlight();
    act(() => {
      result.current.showFlight(flight, {
        kind: "prediction",
        prediction: {
          predictionId: "p",
          flightId: flight.id,
          delayProbability: 0.1,
          explanation: {},
          modelVersion: "m",
          generatedAt: "2026-11-07T18:30:00.000Z",
          cached: false,
        },
      });
    });
    expect(result.current.isCurrent(second)).toBe(false);
    expect(result.current.state).toMatchObject({
      flightNumber: "AA1234",
      destination: "ORD",
      date: "2026-11-07",
      phase: "done",
      results: [flight],
      error: null,
    });
    expect(result.current.state.selected?.kind).toBe("prediction");
  });
});
