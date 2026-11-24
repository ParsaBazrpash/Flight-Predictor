/**
 * TEMP-MODEL-TEST — the temporary test panel's inputs for the Flask model service.
 * Delete with the rest of the harness: `grep -r TEMP-MODEL-TEST src`.
 *
 * "sample" sends a made-up flight and forecast. "live" sends the next real DFW
 * departure, the real forecast and the real schedule, as /api/predict does. Unlike
 * /api/predict, it returns the model's inputs so they can be checked.
 */
import { z } from "zod";
import type { RawForecastSource } from "../ports";
import { dfwDate, scheduleCounts, type ScheduleCounts } from "../schedule-counts";
import {
  MODEL_ORIGIN as ORIGIN,
  requestModel,
  type DayListings,
  type ModelFlight,
  type ModelInput,
  type ModelResult,
} from "./flask-model";
import sampleWeather from "./flask-model-test.sample.json";

const DAY_MS = 24 * 60 * 60 * 1000;
/** Skips flights boarding now, which may be gone before the result is read. */
const MIN_LEAD_MS = 30 * 60 * 1000;

/** Saturday 5:30 PM at DFW, in the sample forecast's rain. Not a real flight. */
const SAMPLE_FLIGHT: ModelFlight = {
  flightNumber: "AA1234",
  origin: ORIGIN,
  destination: "ORD",
  scheduledDeparture: "2026-11-07T23:30:00Z",
  scheduledArrival: "2026-11-08T01:55:00Z",
};

/** The 17:00 hour of Saturday 2025-08-09 in the training data, plus the sample flight. */
const SAMPLE_SCHEDULE: ScheduleCounts = {
  departuresSameDay: 807,
  sameHourFlightNumbers: [
    "AA1234", "AA1076", "AA1155", "AA1351", "AA1607", "AA1868", "AA1890", "AA2009", "AA2153",
    "AA2186", "AA2206", "AA2267", "AA2360", "AA2767", "AA2812", "AA3006", "AA3025", "AA3036",
    "AA3042", "AA3664", "AA3833", "AA3841", "AA4060", "AA472", "AA4886", "AA499", "AA5477",
    "AA5555", "AA558", "AA618", "AA651", "AA685", "AA789", "AA790", "AA884", "AA979", "DL1329",
    "DL32", "F93277", "UA1240", "UA1609",
  ],
};

export const ModelTestRequest = z.object({ source: z.enum(["sample", "live"]) });
type ModelTestSource = z.infer<typeof ModelTestRequest>["source"];

type ModelTestInput = ModelInput & { source: ModelTestSource };

export type ModelTestResponse = {
  source: ModelTestSource;
  flight: ModelFlight;
  result: ModelResult;
};

export function createFlaskModelTest(
  baseUrl: string,
  /** Absent without both provider keys; the mock flights would give meaningless counts. */
  live?: { dayListings: DayListings; weather: RawForecastSource },
) {
  return {
    sampleInput(): ModelTestInput {
      return {
        source: "sample",
        flight: SAMPLE_FLIGHT,
        schedule: SAMPLE_SCHEDULE,
        weather: sampleWeather,
      };
    },

    async liveInput(): Promise<ModelTestInput> {
      if (!live) throw new Error("Live mode needs both provider keys");
      const earliest = Date.now() + MIN_LEAD_MS;

      // Late in the evening today's flights have run out, so try tomorrow as well.
      for (const date of [dfwDate(Date.now()), dfwDate(Date.now() + DAY_MS)]) {
        const flights = await live.dayListings(date);
        const [next] = flights
          .filter(
            (flight) =>
              flight.status === "scheduled" &&
              Date.parse(flight.scheduledDeparture) >= earliest,
          )
          .sort((a, b) => Date.parse(a.scheduledDeparture) - Date.parse(b.scheduledDeparture));
        if (!next) continue;

        const weather = await live.weather.forecast(ORIGIN);
        if (!weather) throw new Error(`No forecast for ${ORIGIN}`);
        return {
          source: "live",
          flight: next,
          schedule: scheduleCounts(flights, next.scheduledDeparture),
          weather,
        };
      }
      throw new Error(`No upcoming departures from ${ORIGIN}`);
    },

    async predict({ source, ...input }: ModelTestInput): Promise<ModelTestResponse> {
      return { source, flight: input.flight, result: await requestModel(baseUrl, input) };
    },
  };
}
