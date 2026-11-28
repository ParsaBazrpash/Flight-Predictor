/**
 * In-memory adapters — scaffolding, not deliverables.
 *
 * These exist so the frontend and the assistant can be built before the flight
 * data provider, the dataset and the trained model are chosen. Every one of
 * them is replaced during Implementation. Nothing here is a design decision.
 */
import { randomUUID } from "node:crypto";
import type {
  AccuracyResponse,
  Flight,
  FlightSearchRequest,
  HistoryRequest,
  HistoryResponse,
  Prediction,
} from "../contracts";
import type {
  FlightRepository,
  HistoryRepository,
  PredictionLog,
  PredictionService,
} from "../ports";
import { dfwDate } from "../schedule-counts";

const DAY = 24 * 60 * 60 * 1000;
const at = (offsetMs: number) => new Date(Date.now() + offsetMs).toISOString();

const FLIGHTS: Flight[] = [
  {
    id: "f-1",
    flightNumber: "AA1234",
    airline: "American Airlines",
    origin: "DFW",
    destination: "ORD",
    scheduledDeparture: at(DAY),
    scheduledArrival: at(DAY + 2.5 * 60 * 60 * 1000),
    status: "scheduled",
  },
  {
    id: "f-2",
    flightNumber: "UA890",
    airline: "United Airlines",
    origin: "DFW",
    destination: "DEN",
    scheduledDeparture: at(2 * DAY),
    scheduledArrival: at(2 * DAY + 2 * 60 * 60 * 1000),
    status: "scheduled",
  },
  {
    // Exercises the UC2 "flight already departed" exception path.
    id: "f-3",
    flightNumber: "DL456",
    airline: "Delta Air Lines",
    origin: "DFW",
    destination: "ATL",
    scheduledDeparture: at(-3 * 60 * 60 * 1000),
    scheduledArrival: at(-1 * 60 * 60 * 1000),
    status: "departed",
  },
];

export const mockFlights: FlightRepository = {
  async search(c: FlightSearchRequest) {
    return FLIGHTS.filter(
      (f) =>
        (!c.flightNumber || f.flightNumber === c.flightNumber) &&
        (!c.origin || f.origin === c.origin) &&
        (!c.destination || f.destination === c.destination) &&
        // Dates are local Dallas dates, as the real provider and the UI use them.
        (!c.date || dfwDate(f.scheduledDeparture) === c.date),
    );
  },
  async findById(id) {
    return FLIGHTS.find((f) => f.id === id) ?? null;
  },
};

export const mockPredictions: PredictionService = {
  async predict(flight: Flight): Promise<Prediction> {
    // Deterministic per flight id so the UI is stable across reloads.
    const seed = [...flight.id].reduce((a, ch) => a + ch.charCodeAt(0), 0);
    const delayProbability = ((seed % 70) + 10) / 100;
    return {
      predictionId: randomUUID(),
      flightId: flight.id,
      delayProbability,
      expectedDelayMinutes:
        delayProbability > 0.5 ? Math.round(delayProbability * 90) : undefined,
      cancellationProbability: ((seed % 7) + 1) / 100,
      diversionProbability: ((seed % 3) + 1) / 200,
      explanation: {
        confidence: 0.72,
        factors: [
          { name: "Historical route delay rate", impact: 0.31 },
          { name: "Scheduled departure hour", impact: 0.18 },
          { name: "Carrier on-time record", impact: -0.09 },
        ],
      },
      modelVersion: "mock-0.0.0",
      generatedAt: new Date().toISOString(),
      cached: false,
    };
  },
};

export const mockHistory: HistoryRepository = {
  async aggregate(criteria: HistoryRequest): Promise<HistoryResponse> {
    void criteria;
    return {
      sampleSize: 1284,
      delayFrequency: 0.34,
      averageDelayMinutes: 27,
      cancellationFrequency: 0.021,
      diversionFrequency: 0.004,
      series: [
        { period: "2026-04", delayFrequency: 0.29, averageDelayMinutes: 24 },
        { period: "2026-05", delayFrequency: 0.33, averageDelayMinutes: 26 },
        { period: "2026-06", delayFrequency: 0.41, averageDelayMinutes: 34 },
        { period: "2026-07", delayFrequency: 0.38, averageDelayMinutes: 31 },
        { period: "2026-08", delayFrequency: 0.3, averageDelayMinutes: 25 },
      ],
    };
  },
};

/** Process-local and therefore lost on every cold start — replace with real storage. */
const logged: Prediction[] = [];

export const mockPredictionLog: PredictionLog = {
  async record(prediction) {
    logged.push(prediction);
  },
  async accuracy(): Promise<AccuracyResponse> {
    return {
      evaluatedPredictions: 0,
      pending: logged.length,
      flaggedForReview: 0,
      computedAt: new Date().toISOString(),
    };
  },
};
