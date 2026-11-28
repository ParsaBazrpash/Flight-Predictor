/** Flight Search & Selection. */
import { NextResponse } from "next/server";
import { FlightSearchRequest } from "@/lib/contracts";
import { fail, parseBody, rateLimited, upstreamFailure } from "@/lib/http";
import { POLICIES } from "@/lib/rate-limit";
import { UnsupportedSearchError } from "@/lib/ports";
import { flights } from "@/lib/services";

export async function POST(request: Request) {
  const limited = rateLimited(request, POLICIES.flights);
  if (limited) return limited;

  const parsed = await parseBody(request, FlightSearchRequest);
  if (!parsed.ok) return parsed.response;

  try {
    const results = await flights.search(parsed.data);
    // Current behavior is serving the searched flights as they are
    // and if there are no flights available then it would return an empty array. NOT an error
    // TODO: Confirm the behavior (if backend serves 404 not 200 then it needs different handling)
    return NextResponse.json({ flights: results });
  } catch (cause) {
    if (cause instanceof UnsupportedSearchError) {
      return fail("VALIDATION_ERROR", cause.message, 400);
    }
    return upstreamFailure(
      "flights.search",
      cause,
      "UPSTREAM_UNAVAILABLE",
      "Flight search is temporarily unavailable. Please try again shortly.",
    );
  }
}
