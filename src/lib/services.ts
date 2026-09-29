/**
 * Composition root — the one place concrete adapters are chosen.
 *
 * Swapping the mocks for real providers happens here and nowhere else.
 */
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

export const flights: FlightRepository = mockFlights;
export const predictions: PredictionService = mockPredictions;
export const history: HistoryRepository = mockHistory;
export const predictionLog: PredictionLog = mockPredictionLog;
