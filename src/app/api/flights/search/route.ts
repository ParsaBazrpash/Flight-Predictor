/** UC1 — Flight Search & Selection. */
import { NextResponse } from "next/server";
import { FlightSearchRequest } from "@/lib/contracts";
import { parseBody, upstreamFailure } from "@/lib/http";
import { flights } from "@/lib/services";

export async function POST(request: Request) {
  const parsed = await parseBody(request, FlightSearchRequest);
  if (!parsed.ok) return parsed.response;

  try {
    const results = await flights.search(parsed.data);
    // UC1 exception: no matches is a normal outcome, not an error. The client
    // renders the "No Flights Found" screen from an empty array.
    return NextResponse.json({ flights: results });
  } catch (cause) {
    return upstreamFailure(
      "flights.search",
      cause,
      "UPSTREAM_UNAVAILABLE",
      "Flight search is temporarily unavailable. Please try again shortly.",
    );
  }
}
