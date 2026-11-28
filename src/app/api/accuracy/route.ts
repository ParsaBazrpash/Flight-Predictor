/**
 * Created the downstream call for the accuracy metrics.
 * TODO: Update the exception handling if needed once the backend service is available.
 */
import { NextResponse } from "next/server";
import { rateLimited, upstreamFailure } from "@/lib/http";
import { POLICIES } from "@/lib/rate-limit";
import { predictionLog } from "@/lib/services";

export async function GET(request: Request) {
  const limited = rateLimited(request, POLICIES.general);
  if (limited) return limited;

  try {
    return NextResponse.json(await predictionLog.accuracy());
  } catch (cause) {
    return upstreamFailure(
      "accuracy.read",
      cause,
      "UPSTREAM_UNAVAILABLE",
      "Accuracy metrics are temporarily unavailable.",
    );
  }
}
