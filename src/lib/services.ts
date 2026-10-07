/**
 * Composition root — the one place concrete adapters are chosen.
 *
 * Swapping the mocks for real providers happens here and nowhere else.
 */
import { createAeroDataBoxFlights } from "./adapters/aerodatabox";
import {
  mockFlights,
  mockHistory,
  mockPredictionLog,
  mockPredictions,
} from "./adapters/mock";
import type {
  FlightRepository,
  HistoryRepository,
  PredictionLog,
  PredictionService,
} from "./ports";

// Real flight data when a key is configured; mocks otherwise, so the app still
// runs for anyone without an AeroDataBox key.
const aeroDataBoxKey = process.env.AERODATABOX_API_KEY;
export const flights: FlightRepository = aeroDataBoxKey
  ? createAeroDataBoxFlights(aeroDataBoxKey)
  : mockFlights;
export const predictions: PredictionService = mockPredictions;
export const history: HistoryRepository = mockHistory;
export const predictionLog: PredictionLog = mockPredictionLog;
