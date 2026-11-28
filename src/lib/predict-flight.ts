/**
 * UC2 — the prediction step, shared by /api/predict and the UC5 assistant so both
 * follow the same rules: departed flights get their actual status, and every
 * prediction generated is logged (UC2, UC6).
 */
import type { ApiErrorCode, Flight, PredictResponse } from "./contracts";
import { FlightNotCoveredError } from "./ports";
import { flights, predictionLog, predictions } from "./services";

export type PredictOutcome =
  | { ok: true; flight: Flight; result: PredictResponse }
  | {
      ok: false;
      code: ApiErrorCode;
      /** Safe to show the user (NFR 4). */
      message: string;
      status: number;
      /** The real cause, for server logs only. */
      cause?: unknown;
      context?: string;
    };

export async function predictFlight(flightId: string): Promise<PredictOutcome> {
  let flight;
  try {
    flight = await flights.findById(flightId);
  } catch (cause) {
    return {
      ok: false,
      code: "UPSTREAM_UNAVAILABLE",
      message: "Flight information is temporarily unavailable. Please try again shortly.",
      status: 503,
      cause,
      context: "predict.lookup",
    };
  }

  if (!flight) {
    return {
      ok: false,
      code: "FLIGHT_NOT_FOUND",
      message: "That flight could not be found.",
      status: 404,
    };
  }

  // TODO: Fix the flight status ENUM based on the backend service
  if (flight.status !== "scheduled") {
    return {
      ok: true,
      flight,
      result: { kind: "actual", flightId: flight.id, status: flight.status },
    };
  }

  try {
    const prediction = await predictions.predict(flight);
    try {
      await predictionLog.record(prediction);
    } catch (cause) {
      console.error("[predict.log] failed to record prediction", cause);
    }
    return { ok: true, flight, result: { kind: "prediction", prediction } };
  } catch (cause) {
    if (cause instanceof FlightNotCoveredError) {
      return { ok: false, code: "PREDICTION_UNAVAILABLE", message: cause.message, status: 404 };
    }
    return {
      ok: false,
      code: "PREDICTION_UNAVAILABLE",
      message: "Predictions are temporarily unavailable.",
      status: 503,
      cause,
      context: "predict.generate",
    };
  }
}
