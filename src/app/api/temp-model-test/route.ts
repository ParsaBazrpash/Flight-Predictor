/**
 * TEMP-MODEL-TEST — backs the temporary test panel. Delete with the rest of the
 * harness: `grep -r TEMP-MODEL-TEST src`.
 *
 * Deliberately not logged to predictionLog: a sample flight would never have an outcome
 * to score, and a live one would be logged without anyone having asked about it.
 */
import { NextResponse } from "next/server";
import { ModelTestRequest } from "@/lib/adapters/flask-model-test";
import { parseBody, upstreamFailure } from "@/lib/http";
import { modelTest } from "@/lib/services";

export async function POST(request: Request) {
  const parsed = await parseBody(request, ModelTestRequest);
  if (!parsed.ok) return parsed.response;

  let input;
  try {
    input = parsed.data.source === "live" ? await modelTest.liveInput() : modelTest.sampleInput();
  } catch (cause) {
    return upstreamFailure(
      "temp-model-test.input",
      cause,
      "UPSTREAM_UNAVAILABLE",
      "Live flight or weather data is unavailable.",
    );
  }

  try {
    return NextResponse.json(await modelTest.predict(input));
  } catch (cause) {
    return upstreamFailure(
      "temp-model-test.predict",
      cause,
      "PREDICTION_UNAVAILABLE",
      "The model service is unavailable.",
    );
  }
}
