/** UC2 — Calculate Delay Probability for a Selected Flight. */
import { NextResponse } from "next/server";
import { PredictRequest } from "@/lib/contracts";
import { fail, parseBody, rateLimited, upstreamFailure } from "@/lib/http";
import { POLICIES } from "@/lib/rate-limit";
import { predictFlight } from "@/lib/predict-flight";

export async function POST(request: Request) {
  const limited = rateLimited(request, POLICIES.flights);
  if (limited) return limited;

  const parsed = await parseBody(request, PredictRequest);
  if (!parsed.ok) return parsed.response;

  const outcome = await predictFlight(parsed.data.flightId);
  if (outcome.ok) return NextResponse.json(outcome.result);

  if (outcome.context) {
    return upstreamFailure(outcome.context, outcome.cause, outcome.code, outcome.message);
  }
  return fail(outcome.code, outcome.message, outcome.status);
}
