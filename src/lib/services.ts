/**
 * Composition root — the one place concrete adapters are chosen.
 *
 * Swapping the mocks for real providers happens here and nowhere else.
 */
import { createAeroDataBoxFlights } from "./adapters/aerodatabox";
import { createFlaskModelTest } from "./adapters/flask-model-test"; // TEMP-MODEL-TEST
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
const weatherApi = weatherApiKey ? createWeatherApi(weatherApiKey) : null;
export const weather: WeatherRepository | null = weatherApi;

// TEMP-MODEL-TEST — the temporary test panel's Flask service. `predictions` above
// stays mocked until the model can fill the UC2 Prediction. On Vercel, MODEL_API_URL
// comes from the service binding in vercel.json; the default is for a local `flask run`.
export const modelTest = createFlaskModelTest(
  process.env.MODEL_API_URL || "http://localhost:5001",
  aeroDataBoxKey && weatherApi ? { flights, weather: weatherApi } : undefined,
);
