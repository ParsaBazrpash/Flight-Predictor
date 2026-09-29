/**
 * UC6 — Track Prediction Accuracy Over Time.
 *
 * Maintainer-facing, not an end-user surface. Access control is an open
 * decision for the Architecture Documentation; neither baseline document
 * specifies an authentication mechanism.
 */
import { NextResponse } from "next/server";
import { upstreamFailure } from "@/lib/http";
import { predictionLog } from "@/lib/services";

export async function GET() {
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
