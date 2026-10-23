/**
 * Composition root — the one place concrete adapters are chosen.
 *
 * Swapping the mocks for real providers happens here and nowhere else.
 */
import { createAeroDataBoxFlights } from "./adapters/aerodatabox";
import { createWeatherApi } from "./adapters/weatherapi";
import {
  mockFlights,
  mockHistory,
  mockPredictionLog,
  mockPredictions,
} from "./adapters/mock";
import { restrictOrigins } from "./restrict-origins";
import { SERVICE_AREA } from "./service-area";
import type {
  FlightRepository,
  HistoryRepository,
  PredictionLog,
  PredictionService,
  WeatherRepository,
} from "./ports";

// Real flight data when a key is configured; mocks otherwise, so the app still
// runs for anyone without an AeroDataBox key.
const aeroDataBoxKey = process.env.AERODATABOX_API_KEY;
const flightSource: FlightRepository = aeroDataBoxKey
  ? createAeroDataBoxFlights(aeroDataBoxKey, {
      destinationCountries: SERVICE_AREA.destinationCountries,
    })
  : mockFlights;

// Every source is limited to the service area (Dallas departures).
export const flights: FlightRepository = restrictOrigins(
  flightSource,
  SERVICE_AREA.origins,
  SERVICE_AREA.originLabel,
);
export const predictions: PredictionService = mockPredictions;
export const history: HistoryRepository = mockHistory;
export const predictionLog: PredictionLog = mockPredictionLog;

// Airport weather needs a WeatherAPI.com key. Without one there is no weather
// source, and the route reports weather as unavailable (NFR 5 notice).
const weatherApiKey = process.env.WEATHERAPI_KEY;
export const weather: WeatherRepository | null = weatherApiKey
  ? createWeatherApi(weatherApiKey)
  : null;
