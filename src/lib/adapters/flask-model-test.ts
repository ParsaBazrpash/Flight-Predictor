/**
 * TEMP-MODEL-TEST — the temporary test panel's call to the Flask model service.
 * Delete with the rest of the harness: `grep -r TEMP-MODEL-TEST src`.
 *
 * "sample" sends a made-up flight and forecast. "live" sends the next real DFW
 * departure, the real forecast and real schedule counts. Both send forecast.json in
 * the shape adapters/weatherapi.ts receives from the provider. The types live here,
 * not in contracts.ts, because this is not a contract the team compiles against, and
 * the model does not yet fill the UC2 `Prediction`.
 */
import { z } from "zod";
import { Probability, type Flight } from "../contracts";
import type { FlightRepository, RawForecastSource } from "../ports";
import { dfwDate, scheduleCounts, type ScheduleCounts } from "../schedule-counts";
import { fetchWithRetry } from "./fetch-with-retry";
import sampleWeather from "./flask-model-test.sample.json";

const ORIGIN = "DFW";
const DAY_MS = 24 * 60 * 60 * 1000;
/** Listing a day costs 4 of the 400 monthly AeroDataBox units, so keep it an hour. */
const LISTING_TTL_MS = 60 * 60 * 1000;
/** Skips flights boarding now, which may be gone before the result is read. */
const MIN_LEAD_MS = 30 * 60 * 1000;

type ModelFlight = Pick<
  Flight,
  "flightNumber" | "origin" | "destination" | "scheduledDeparture" | "scheduledArrival"
>;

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

const ModelResult = z.object({
  delayProbability: Probability,
  modelVersion: z.string(),
  generatedAt: z.iso.datetime(),
  weatherReading: z.object({
    kind: z.enum(["current", "forecast"]),
    time: z.iso.datetime(),
    conditionCode: z.number().int(),
    conditionText: z.string(),
    windKph: z.number().min(0),
    windDegree: z.number().min(0).max(360),
  }),
  /** The exact inputs the model received, in the order it was fitted on. Null is blank. */
  features: z.record(z.string(), z.union([z.string(), z.number(), z.null()])),
});

interface ModelTestInput {
  source: ModelTestSource;
  flight: ModelFlight;
  schedule: ScheduleCounts;
  weather: unknown;
}

export type ModelTestResponse = {
  source: ModelTestSource;
  flight: ModelFlight;
  result: z.infer<typeof ModelResult>;
};

export function createFlaskModelTest(
  baseUrl: string,
  /** Absent without both provider keys; the mock flights would give meaningless counts. */
  live?: { flights: FlightRepository; weather: RawForecastSource },
) {
  const listings = new Map<string, { expires: number; flights: Flight[] }>();

  async function listing(source: NonNullable<typeof live>, date: string) {
    const hit = listings.get(date);
    if (hit && hit.expires > Date.now()) return hit.flights;
    const flights = await source.flights.search({ origin: ORIGIN, date });
    listings.set(date, { expires: Date.now() + LISTING_TTL_MS, flights });
    return flights;
  }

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
        const flights = await listing(live, date);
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

    async predict({ source, flight, schedule, weather }: ModelTestInput): Promise<ModelTestResponse> {
      const res = await fetchWithRetry(new URL("predict", baseUrl).href, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          flight: {
            flightNumber: flight.flightNumber,
            origin: flight.origin,
            destination: flight.destination,
            scheduledDeparture: flight.scheduledDeparture,
            scheduledArrival: flight.scheduledArrival,
          },
          schedule,
          weather,
        }),
        cache: "no-store",
      });
      return { source, flight, result: ModelResult.parse(await res.json()) };
    },
  };
}
