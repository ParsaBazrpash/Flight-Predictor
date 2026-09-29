/** UC2 — Calculate Delay Probability for a Selected Flight. */
import { NextResponse } from "next/server";
import { PredictRequest } from "@/lib/contracts";
import { fail, parseBody, upstreamFailure } from "@/lib/http";
import { flights, predictionLog, predictions } from "@/lib/services";

export async function POST(request: Request) {
  const parsed = await parseBody(request, PredictRequest);
  if (!parsed.ok) return parsed.response;

  let flight;
  try {
    flight = await flights.findById(parsed.data.flightId);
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

  // UC2 exception: the flight has already departed, so report what actually
  // happened rather than predicting a past event.
  if (flight.status !== "scheduled") {
    return NextResponse.json({
      kind: "actual" as const,
      flightId: flight.id,
      status: flight.status,
    });
  }

  try {
    const prediction = await predictions.predict(flight);

    // UC2 requires the prediction to be recorded for UC6 accuracy tracking.
    // A logging failure must not deny the user their result, so it is awaited
    // but non-fatal.
    try {
      await predictionLog.record(prediction);
    } catch (cause) {
      console.error("[predict.log] failed to record prediction", cause);
    }

    return NextResponse.json({ kind: "prediction" as const, prediction });
  } catch (cause) {
    return upstreamFailure(
      "predict.generate",
      cause,
      "PREDICTION_UNAVAILABLE",
      "Predictions are temporarily unavailable.",
    );
  }
}
