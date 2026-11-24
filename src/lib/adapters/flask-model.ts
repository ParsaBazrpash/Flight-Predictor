/**
 * The delay model, served by the Flask service in backend/. Implements
 * PredictionService (UC2).
 *
 * The model predicts a delay probability and nothing else, so the other quantities and
 * the explanation are left out rather than filled in: UC4 and UC5 forbid an explanation
 * the service did not provide. Its inputs are passed on as inputs.
 */
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { ModelInputs, Probability, WeatherReading, type Flight } from "../contracts";
import {
  FlightNotCoveredError,
  type FlightRepository,
  type PredictionService,
  type RawForecastSource,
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
  /** Null when unknown. The model then scores the flight without it. */
  schedule: ScheduleCounts | null;
  /** WeatherAPI's forecast.json, unmodified, or null. */
  weather: unknown;
}

const ModelResult = z.object({
  delayProbability: Probability,
  modelVersion: z.string(),
  generatedAt: z.iso.datetime(),
  /** Null without weather for the departure, such as beyond the forecast. */
  weatherReading: WeatherReading.nullable(),
  features: ModelInputs,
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

/** An input the prediction can go ahead without. The reason it is missing is logged. */
async function orNull<T>(input: string, load: Promise<T>): Promise<T | null> {
  try {
    return await load;
  } catch (cause) {
    console.error(`[flask-model] predicting without ${input}`, cause);
    return null;
  }
}

export function createFlaskModel(
  baseUrl: string,
  dayListings: DayListings,
  /** Null without a WeatherAPI key. */
  weather: RawForecastSource | null,
): PredictionService {
  async function schedule(flight: Flight): Promise<ScheduleCounts> {
    const listing = await dayListings(dfwDate(flight.scheduledDeparture));
    // An empty day is a failed listing, not a day without flights.
    if (listing.length === 0) throw new Error("Empty departure listing");
    return scheduleCounts(listing, flight.scheduledDeparture);
  }

  return {
    async predict(flight) {
      if (flight.origin !== MODEL_ORIGIN) {
        throw new FlightNotCoveredError(
          `Predictions are only available for flights departing ${MODEL_ORIGIN}.`,
        );
      }
      // Together, so a slow provider costs its timeout once (NFR 2).
      const [forecast, counts] = await Promise.all([
        weather && orNull("weather", weather.forecast(MODEL_ORIGIN)),
        orNull("schedule counts", schedule(flight)),
      ]);
      const result = await requestModel(baseUrl, {
        flight,
        schedule: counts,
        weather: forecast,
      });
      return {
        predictionId: randomUUID(),
        flightId: flight.id,
        delayProbability: result.delayProbability,
        explanation: {},
        weatherReading: result.weatherReading ?? undefined,
        inputs: result.features,
        modelVersion: result.modelVersion,
        generatedAt: result.generatedAt,
        cached: false,
      };
    },
  };
}
