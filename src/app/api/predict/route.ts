/** UC2 — Calculate Delay Probability for a Selected Flight. */
import { NextResponse } from "next/server";
import { PredictRequest } from "@/lib/contracts";
import { fail, parseBody, upstreamFailure } from "@/lib/http";
import { FlightNotCoveredError, ForecastUnavailableError } from "@/lib/ports";
import { flights, predictionLog, predictions } from "@/lib/services";

export async function POST(request: Request) {
  const parsed = await parseBody(request, PredictRequest);
  if (!parsed.ok) return parsed.response;

  let flight;
  try {
    flight = await flights.findById(parsed.data.flightId);
    // TODO: Consider adding caching or validation for the flight lookup if needed.
  } catch (cause) {
    return upstreamFailure(
      "predict.lookup",
      cause,
      "UPSTREAM_UNAVAILABLE",
      "Flight information is temporarily unavailable. Please try again shortly.",
    );
  }

  if (!flight) {
    return fail("FLIGHT_NOT_FOUND", "That flight could not be found.", 404);
  }

  // TODO: Fix the flight status ENUM based on the backend service
  if (flight.status !== "scheduled") {
    return NextResponse.json({
      kind: "actual" as const,
      flightId: flight.id,
      status: flight.status,
    });
  }

  try {
    const prediction = await predictions.predict(flight);
    try {
      await predictionLog.record(prediction);
    } catch (cause) {
      console.error("[predict.log] failed to record prediction", cause);
    }

    return NextResponse.json({ kind: "prediction" as const, prediction });
  } catch (cause) {
    if (cause instanceof FlightNotCoveredError) {
      return fail("PREDICTION_UNAVAILABLE", cause.message, 404);
    }
    if (cause instanceof ForecastUnavailableError) {
      return fail("FORECAST_OUT_OF_RANGE", `No prediction yet. ${cause.message}`, 404);
    }
    return upstreamFailure(
      "predict.generate",
      cause,
      "PREDICTION_UNAVAILABLE",
      "Predictions are temporarily unavailable.",
    );
  }
}
