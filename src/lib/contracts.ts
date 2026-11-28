/**
 * API contracts for the Predictive Analytics Application.
 *
 * SINGLE SOURCE OF TRUTH for every interface between frontend, backend and the
 * prediction service. Both sides import from here. Changing a schema is a
 * cross-team decision — announce it before merging.
 *
 * Why Zod: one definition satisfies three baseline requirements at once —
 *   - Security NFR 4 ("validate user input at all time")
 *   - the UC5 assistant's tool schemas (z.toJSONSchema)
 *   - compile-time types for the frontend (z.infer)
 */
import { z } from "zod";

/* ---------------------------------------------------------------- primitives */

/** IATA airport code, e.g. DFW. */
export const AirportCode = z
  .string()
  .regex(/^[A-Z]{3}$/, "Airport code must be 3 uppercase letters");

/** e.g. AA1234 — 2-char airline designator plus 1-4 digits. */
export const FlightNumber = z
  .string()
  .regex(/^[A-Z0-9]{2}\d{1,4}$/, "Flight number must look like AA1234");

/** Calendar date, YYYY-MM-DD. */
export const IsoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Date must be YYYY-MM-DD");

export const Probability = z.number().min(0).max(1);

export const FlightStatus = z.enum([
  "scheduled",
  "departed",
  "arrived",
  "cancelled",
  "diverted",
]);

/* ------------------------------------------------------------------- domain */

export const Flight = z.object({
  id: z.string(),
  flightNumber: FlightNumber,
  airline: z.string(),
  origin: AirportCode,
  destination: AirportCode,
  scheduledDeparture: z.iso.datetime(),
  scheduledArrival: z.iso.datetime(),
  status: FlightStatus,
});
export type Flight = z.infer<typeof Flight>;

/**
 * UC4 — View Prediction Confidence and Factors.
 *
 * Both fields are OPTIONAL by requirement, not by oversight. When the backend
 * cannot supply them the UI shows the bare prediction. Never synthesize them:
 * UC5 explicitly forbids fabricating an explanation the services did not provide.
 */
export const PredictionExplanation = z.object({
  confidence: Probability.optional(),
  factors: z
    .array(
      z.object({
        name: z.string(),
        /** Signed contribution: positive pushes toward disruption. */
        impact: z.number(),
        description: z.string().optional(),
      }),
    )
    .optional(),
});
export type PredictionExplanation = z.infer<typeof PredictionExplanation>;

/**
 * The weather the model read: conditions now, or the forecast for the departure hour.
 * Null where the provider left a field out.
 */
export const WeatherReading = z.object({
  kind: z.enum(["current", "forecast"]),
  time: z.iso.datetime(),
  /** WeatherAPI's condition code and its wording. */
  conditionCode: z.number().int().nullable(),
  conditionText: z.string(),
  windKph: z.number().min(0).nullable(),
  windDegree: z.number().min(0).max(360).nullable(),
});
export type WeatherReading = z.infer<typeof WeatherReading>;

/** A model's inputs by its own names, in the order it was fitted on. Null is blank. */
export const ModelInputs = z.record(z.string(), z.union([z.string(), z.number(), z.null()]));
export type ModelInputs = z.infer<typeof ModelInputs>;

/**
 * UC2 — the four predicted quantities.
 *
 * Only the delay probability is required, because it is all the delay model gives.
 * The other three stay absent until a model predicts them. Never fill them in.
 */
export const Prediction = z.object({
  predictionId: z.string(),
  flightId: z.string(),
  /** Chance of departing 15 or more minutes late. */
  delayProbability: Probability,
  /** Only present when a delay is predicted. */
  expectedDelayMinutes: z.number().min(0).optional(),
  cancellationProbability: Probability.optional(),
  diversionProbability: Probability.optional(),
  explanation: PredictionExplanation,
  /**
   * What the model was given, when the service reports it. Not an explanation: it does
   * not say how much any input mattered, so never present it as factors (UC4, UC5).
   * `weatherReading` is absent when there was no weather for the departure.
   */
  weatherReading: WeatherReading.optional(),
  inputs: ModelInputs.optional(),
  modelVersion: z.string(),
  generatedAt: z.iso.datetime(),
  /** True when served from cache during a connectivity failure (UC2 exception). */
  cached: z.boolean().default(false),
  /** Populated only when `cached` is true — the UI must show it. */
  lastUpdated: z.iso.datetime().optional(),
});
export type Prediction = z.infer<typeof Prediction>;

/* ------------------------------------------------------ UC1: search endpoint */

/** At least one criterion required — an empty search is not a valid query. */
export const FlightSearchRequest = z
  .object({
    flightNumber: FlightNumber.optional(),
    origin: AirportCode.optional(),
    destination: AirportCode.optional(),
    date: IsoDate.optional(),
  })
  .refine((v) => Object.values(v).some(Boolean), {
    message: "Provide a flight number, a route, or a date",
  });
export type FlightSearchRequest = z.infer<typeof FlightSearchRequest>;

export const FlightSearchResponse = z.object({
  flights: z.array(Flight),
});
export type FlightSearchResponse = z.infer<typeof FlightSearchResponse>;

/* --------------------------------------------------- UC2: predict endpoint */

export const PredictRequest = z.object({ flightId: z.string().min(1) });
export type PredictRequest = z.infer<typeof PredictRequest>;

/**
 * UC2 exception: flight already departed. The system returns the actual status
 * instead of a prediction, so the UI must handle a discriminated response.
 */
export const PredictResponse = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("prediction"), prediction: Prediction }),
  z.object({
    kind: z.literal("actual"),
    flightId: z.string(),
    status: FlightStatus,
    actualDelayMinutes: z.number().optional(),
  }),
]);
export type PredictResponse = z.infer<typeof PredictResponse>;

/* --------------------------------------------------- UC3: history endpoint */

export const HistoryRequest = z
  .object({
    flightNumber: FlightNumber.optional(),
    origin: AirportCode.optional(),
    destination: AirportCode.optional(),
    airline: z.string().optional(),
    from: IsoDate.optional(),
    to: IsoDate.optional(),
  })
  .refine((v) => Object.values(v).some(Boolean), {
    message: "Select at least one filter",
  });
export type HistoryRequest = z.infer<typeof HistoryRequest>;

export const HistoryResponse = z.object({
  sampleSize: z.number().int().min(0),
  delayFrequency: Probability,
  averageDelayMinutes: z.number().min(0),
  cancellationFrequency: Probability,
  diversionFrequency: Probability,
  /** Ordered oldest → newest, for the trend chart. */
  series: z.array(
    z.object({
      period: z.string(),
      delayFrequency: Probability,
      averageDelayMinutes: z.number().min(0),
    }),
  ),
});
export type HistoryResponse = z.infer<typeof HistoryResponse>;

/* ----------------------------------------- UC6: accuracy (maintainer-facing) */

export const AccuracyResponse = z.object({
  evaluatedPredictions: z.number().int().min(0),
  /** Unresolved outcomes awaiting the next data sync. */
  pending: z.number().int().min(0),
  /** Corrupted or mismatched records flagged for manual review. */
  flaggedForReview: z.number().int().min(0),
  delayErrorRate: Probability.optional(),
  delayPrecision: Probability.optional(),
  computedAt: z.iso.datetime(),
});
export type AccuracyResponse = z.infer<typeof AccuracyResponse>;

/* ------------------------------------------- weather: contextual information */

/**
 * Current conditions at an airport — the "contextual flight information" the
 * NOT a prediction factor and must never be presented as one (UC4/UC5 forbid
 */
export const WeatherCondition = z.enum([
  "clear",
  "partly-cloudy",
  "cloudy",
  "fog",
  "rain",
  "snow",
  "thunderstorm",
  "unknown",
]);
export type WeatherCondition = z.infer<typeof WeatherCondition>;

export const Weather = z.object({
  airport: AirportCode,
  /**
   * "current" = conditions now; "forecast" = the provider's hourly forecast for
   * the requested time. The UI must label which one it is showing.
   */
  kind: z.enum(["current", "forecast"]),
  /** Provider's place name for the airport, e.g. "Fort Worth". */
  place: z.string(),
  condition: WeatherCondition,
  /** Provider's own wording, e.g. "Partly Cloudy". */
  description: z.string(),
  isDaytime: z.boolean(),
  temperatureF: z.number(),
  temperatureC: z.number(),
  windMph: z.number().min(0),
  /** 16-point compass, the direction the wind blows FROM. */
  windDirection: z.string(),
  windDegree: z.number().min(0).max(360),
  /** Present only when gusts exceed the sustained wind. */
  windGustMph: z.number().min(0).optional(),
  visibilityMiles: z.number().min(0),
  humidityPercent: z.number().min(0).max(100),
  /** Current: when the reading was taken. Forecast: the hour it is for. */
  time: z.iso.datetime(),
});
export type Weather = z.infer<typeof Weather>;

export const WeatherRequest = z.object({
  airport: AirportCode,
  /** Time to forecast for (scheduled departure/arrival). Omit for current conditions. */
  at: z.iso.datetime().optional(),
});
export type WeatherRequest = z.infer<typeof WeatherRequest>;

export const WeatherResponse = z.object({ weather: Weather });
export type WeatherResponse = z.infer<typeof WeatherResponse>;

/* ------------------------------------------------- UC5: assistant endpoint */

/** NFR 4 input validation: questions and history stay short and bounded. */
export const ASSISTANT_LIMITS = {
  questionChars: 500,
  turnChars: 4000,
  turns: 20,
} as const;

/**
 * One turn of the conversation, as plain text. The server keeps no conversation
 * state (NFR 4), so the browser sends the history it is showing with each question.
 */
export const AssistantTurn = z.object({
  role: z.enum(["user", "assistant"]),
  content: z.string().trim().min(1).max(ASSISTANT_LIMITS.turnChars),
  /**
   * Assistant turns only: the server's signature over `content`, from the `done`
   * event. An assistant turn without a valid one is dropped, so a forged
   * "assistant" message cannot steer the model.
   */
  signature: z.string().max(128).optional(),
});
export type AssistantTurn = z.infer<typeof AssistantTurn>;

export const AssistantRequest = z
  .object({
    messages: z.array(AssistantTurn).min(1).max(ASSISTANT_LIMITS.turns),
  })
  .refine((v) => v.messages[0]?.role === "user", {
    message: "The conversation must start with a question",
  })
  .refine((v) => v.messages.at(-1)?.role === "user", {
    message: "The last message must be a question",
  })
  .refine((v) => (v.messages.at(-1)?.content.length ?? 0) <= ASSISTANT_LIMITS.questionChars, {
    message: `Questions are limited to ${ASSISTANT_LIMITS.questionChars} characters`,
  });
export type AssistantRequest = z.infer<typeof AssistantRequest>;

/**
 * The assistant's reply, streamed as newline-delimited JSON: one event per line.
 * Cards carry the same payloads the search and predict endpoints return, so the
 * assistant can never show a number those endpoints did not produce (UC5).
 */
export const AssistantEvent = z.discriminatedUnion("type", [
  /** What the assistant is doing, before its answer starts. */
  z.object({ type: z.literal("status"), text: z.string() }),
  /** A piece of the answer text. */
  z.object({ type: z.literal("text"), text: z.string() }),
  /** UC1 through the assistant. */
  z.object({ type: z.literal("flights"), flights: z.array(Flight) }),
  /** UC2 through the assistant: a prediction, or the actual status if departed. */
  z.object({ type: z.literal("prediction"), flight: Flight, result: PredictResponse }),
  /** UC5 exception, ambiguous query: suggested rephrasings. */
  z.object({ type: z.literal("clarify"), options: z.array(z.string()) }),
  /** UC5 exception, LLM unavailable: point the user to the search form. */
  z.object({ type: z.literal("fallback") }),
  /**
   * Always the last event. `turn` is this reply as the model should read it next
   * time, signed: send it back as-is in the next request's history.
   */
  z.object({
    type: z.literal("done"),
    turn: z.object({ content: z.string(), signature: z.string() }).optional(),
  }),
]);
export type AssistantEvent = z.infer<typeof AssistantEvent>;

/* --------------------------------------------------------------- API errors */

export const ApiErrorCode = z.enum([
  "VALIDATION_ERROR",
  "FLIGHT_NOT_FOUND",
  "NO_FLIGHTS_FOUND",
  "UPSTREAM_UNAVAILABLE",
  "PREDICTION_UNAVAILABLE",
  "HISTORY_UNAVAILABLE",
  "WEATHER_UNAVAILABLE",
  /** Requested time is beyond the forecast window — expected, not a failure. */
  "FORECAST_OUT_OF_RANGE",
  /** Too many requests from this client. The response carries Retry-After. */
  "RATE_LIMITED",
]);
export type ApiErrorCode = z.infer<typeof ApiErrorCode>;

/**
 * Security NFR 4: error messages must not disclose system internals. Responses
 * carry a stable code plus a user-safe message — never a stack trace or an
 * upstream provider's raw error.
 */
export const ApiError = z.object({
  error: z.object({
    code: ApiErrorCode,
    message: z.string(),
  }),
});
export type ApiError = z.infer<typeof ApiError>;
