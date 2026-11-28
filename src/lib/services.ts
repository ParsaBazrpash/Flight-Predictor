/**
 * Composition root — the one place concrete adapters are chosen.
 *
 * Swapping the mocks for real providers happens here and nowhere else.
 */
import { createAeroDataBoxFlights } from "./adapters/aerodatabox";
import { createAnthropicAssistant, createAnthropicGuard } from "./adapters/anthropic-assistant";
import { createDayListings, createFlaskModel } from "./adapters/flask-model";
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
  AssistantGuard,
  AssistantModel,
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
export const history: HistoryRepository = mockHistory;
export const predictionLog: PredictionLog = mockPredictionLog;

// Airport weather needs a WeatherAPI.com key. Without one there is no weather
// source, and the route reports weather as unavailable (NFR 5 notice).
const weatherApiKey = process.env.WEATHERAPI_KEY;
const weatherApi = weatherApiKey ? createWeatherApi(weatherApiKey) : null;
export const weather: WeatherRepository | null = weatherApi;

// The Flask model service. On Vercel, MODEL_API_URL comes from the service binding in
// vercel.json; the default is for a local `flask run`.
const modelUrl = process.env.MODEL_API_URL || "http://localhost:5001";
const dayListings = createDayListings(flights);

// Mock predictions only ever go with mock flights. On real ones they would pass for real.
export const predictions: PredictionService = aeroDataBoxKey
  ? createFlaskModel(modelUrl, dayListings, weatherApi)
  : mockPredictions;

// The UC5 assistant's model. Without a key there is none, and the assistant shows
// its "unavailable, use search" fallback, as it would during an outage.
const anthropicKey = process.env.ANTHROPIC_API_KEY;
export const assistant: AssistantModel | null = anthropicKey
  ? createAnthropicAssistant(anthropicKey)
  : null;
// Screens every question before the assistant sees it. No guard, no assistant.
export const assistantGuard: AssistantGuard | null = anthropicKey
  ? createAnthropicGuard(anthropicKey)
  : null;
