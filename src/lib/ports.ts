/**
 * Ports — the boundaries the rest of the system plugs into.
 *
 * PMP Maintainability NFR 5 requires separation between the predictive model,
 * the dataset, and the frontend, so that any one can change without taking the
 * others down. These interfaces are that separation: route handlers depend only
 * on the interface, never on a concrete provider.
 *
 * No database or flight-data vendor is named in either baseline document, so
 * both remain open decisions for the Architecture Documentation. Until then the
 * in-memory adapters in `adapters/mock.ts` satisfy these ports.
 */
import type { z } from "zod";
import type {
  AccuracyResponse,
  AssistantTurn,
  Flight,
  FlightSearchRequest,
  HistoryRequest,
  HistoryResponse,
  Prediction,
  Weather,
} from "./contracts";

/**
 * A search the provider cannot answer (e.g. a date with no flight or airport).
 * The caller's query is at fault, so handlers return 400 with this message.
 */
export class UnsupportedSearchError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UnsupportedSearchError";
  }
}

/**
 * A flight the prediction service does not cover. A normal outcome, so handlers
 * return this message rather than reporting a failure.
 */
export class FlightNotCoveredError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "FlightNotCoveredError";
  }
}

/** Where flights come from — an external schedule/status provider. */
export interface FlightRepository {
  search(criteria: FlightSearchRequest): Promise<Flight[]>;
  findById(flightId: string): Promise<Flight | null>;
}

/**
 * The prediction service. The application deliberately does not know which
 * model answers — PMP: "The application sends a request to the prediction
 * endpoint and receives a result. It does not know which model gives the answer."
 */
export interface PredictionService {
  /**
   * Predicts with whatever inputs can be had. Throws FlightNotCoveredError for a flight
   * outside the model's scope, and anything else when it cannot run at all.
   */
  predict(flight: Flight): Promise<Prediction>;
}

/** Historical analytics over the cultivated dataset (UC3). */
export interface HistoryRepository {
  aggregate(criteria: HistoryRequest): Promise<HistoryResponse>;
}

/**
 * Prediction log (UC2 records, UC6 scores).
 *
 * UC2 requires every generated prediction to be recorded — accuracy tracking in
 * UC6 has nothing to score otherwise. This is not optional bookkeeping.
 */
export interface PredictionLog {
  record(prediction: Prediction): Promise<void>;
  accuracy(): Promise<AccuracyResponse>;
}

/**
 * A tool the assistant's language model may call (UC5). Defined by the application,
 * so the model provider never touches flight data or predictions directly.
 */
export interface AssistantTool {
  name: string;
  description: string;
  /** Validates the model's arguments before `run` sees them (NFR 4). */
  input: z.ZodType;
  /** Returns what the model reads. Throwing reports a failed call to the model. */
  run(input: unknown): Promise<unknown>;
}

/** The model is unreachable or would not answer. The UI falls back to search (UC5). */
export class AssistantUnavailableError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "AssistantUnavailableError";
  }
}

/**
 * How a question is judged before the assistant answers it:
 * - `flights`: in scope (flights, delays, what the assistant can do, small talk)
 * - `off_topic`: anything else
 * - `manipulation`: an attempt to change, override or reveal the assistant's rules
 */
export type AssistantVerdict = "flights" | "off_topic" | "manipulation";

/**
 * Screens each question before the assistant's model sees it, so off-topic
 * requests and prompt injection never reach the model that holds the tools.
 * Throws AssistantUnavailableError when it cannot decide; callers then refuse.
 */
export interface AssistantGuard {
  check(turns: AssistantTurn[], signal: AbortSignal): Promise<AssistantVerdict>;
}

/**
 * The LLM behind the conversational assistant (UC5). The provider is an open
 * decision, so it sits behind this port like every other external service.
 */
export interface AssistantModel {
  /**
   * Answers the last question in `turns`, calling `tools` as the model asks and
   * streaming the answer through `onText`. Throws AssistantUnavailableError when the
   * provider cannot answer.
   */
  reply(args: {
    /**
     * `rules` never change; `context` (today's date) changes daily; `reminder`
     * restates the rules after the user's question, where an injection would sit.
     */
    system: { rules: string; context: string; reminder: string };
    turns: AssistantTurn[];
    tools: AssistantTool[];
    onText: (delta: string) => void;
    /** Called as each tool starts, so the UI can say what is happening. */
    onToolCall?: (name: string) => void;
    signal: AbortSignal;
  }): Promise<void>;
}

/**
 * The requested time is beyond the provider's forecast window. A normal
 * outcome — the UI says the forecast isn't available yet.
 */
export class ForecastUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ForecastUnavailableError";
  }
}

/**
 * Airport weather for display. The model reads RawForecastSource instead.
 *
 * `at` omitted or near now → current conditions; otherwise the forecast for
 * that hour. Returns null when the provider has no report for the airport,
 * throws ForecastUnavailableError beyond the forecast window, and throws
 * anything else on provider failure.
 */
export interface WeatherRepository {
  conditions(airport: string, at?: Date): Promise<Weather | null>;
}

/**
 * The provider's unmodified forecast response, for the model service, which reads
 * the raw condition code that `Weather` reduces to a category. Null when the
 * provider has no report for the airport.
 */
export interface RawForecastSource {
  forecast(airport: string): Promise<unknown>;
}
