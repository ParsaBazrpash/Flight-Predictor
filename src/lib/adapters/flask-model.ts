/**
 * The delay model, served by the Flask service in backend/. Implements
 * PredictionService (UC2).
 *
 * The model gives a delay probability and nothing else, so the rest of `Prediction`
 * is left out rather than filled in: UC4 and UC5 forbid an explanation the service
 * did not provide.
 */
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { Probability, type Flight } from "../contracts";
import {
  FlightNotCoveredError,
  type FlightRepository,
  type PredictionService,
  type RawForecastSource,
  type WeatherRepository,
} from "../ports";
import { dfwDate, scheduleCounts, type ScheduleCounts } from "../schedule-counts";
import { fetchWithRetry } from "./fetch-with-retry";

/** The only origin the model was trained on. */
export const MODEL_ORIGIN = "DFW";
/** Listing a day costs 4 of the 400 monthly AeroDataBox units, so keep it an hour. */
const LISTING_TTL_MS = 60 * 60 * 1000;

export type ModelFlight = Pick<
  Flight,
  "flightNumber" | "origin" | "destination" | "scheduledDeparture" | "scheduledArrival"
>;

export interface ModelInput {
  flight: ModelFlight;
  schedule: ScheduleCounts;
  /** WeatherAPI's forecast.json, unmodified. */
  weather: unknown;
}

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
export type ModelResult = z.infer<typeof ModelResult>;

export async function requestModel(
  baseUrl: string,
  { flight, schedule, weather }: ModelInput,
): Promise<ModelResult> {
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
  return ModelResult.parse(await res.json());
}

/** Every departure from the model's origin on a local date. */
export type DayListings = (date: string) => Promise<Flight[]>;

/** Per instance and best-effort on serverless; protects the AeroDataBox quota. */
export function createDayListings(flights: FlightRepository): DayListings {
  const cache = new Map<string, { expires: number; listing: Promise<Flight[]> }>();

  return (date) => {
    const hit = cache.get(date);
    if (hit && hit.expires > Date.now()) return hit.listing;

    // Holds the promise, so simultaneous requests for a date share one listing.
    const entry = {
      expires: Date.now() + LISTING_TTL_MS,
      listing: flights.search({ origin: MODEL_ORIGIN, date }),
    };
    cache.set(date, entry);
    // Neither a failure nor an empty day is worth keeping.
    const drop = () => {
      if (cache.get(date) === entry) cache.delete(date);
    };
    entry.listing.then((listing) => listing.length === 0 && drop(), drop);
    return entry.listing;
  };
}

export function createFlaskModel(
  baseUrl: string,
  dayListings: DayListings,
  /** Null without a WeatherAPI key, which leaves nothing to predict from. */
  weather: (WeatherRepository & RawForecastSource) | null,
): PredictionService {
  return {
    async predict(flight) {
      if (flight.origin !== MODEL_ORIGIN) {
        throw new FlightNotCoveredError(
          `Predictions are only available for flights departing ${MODEL_ORIGIN}.`,
        );
      }
      if (!weather) throw new Error("Predictions need a weather provider key");

      // Throws when the departure is beyond the forecast. Weather comes first because
      // the listing spends quota, which a flight that cannot be predicted should not.
      await weather.conditions(MODEL_ORIGIN, new Date(flight.scheduledDeparture));
      const forecast = await weather.forecast(MODEL_ORIGIN);
      if (!forecast) throw new Error(`No forecast for ${MODEL_ORIGIN}`);

      const listing = await dayListings(dfwDate(flight.scheduledDeparture));
      const schedule = scheduleCounts(listing, flight.scheduledDeparture);
      // An empty day is a failed listing. The model would score it with confidence.
      if (schedule.departuresSameDay === 0) throw new Error("Empty departure listing");

      const result = await requestModel(baseUrl, { flight, schedule, weather: forecast });
      return {
        predictionId: randomUUID(),
        flightId: flight.id,
        delayProbability: result.delayProbability,
        explanation: {},
        modelVersion: result.modelVersion,
        generatedAt: result.generatedAt,
        cached: false,
      };
    },
  };
}
