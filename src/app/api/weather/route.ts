/**
 * Airport weather — contextual flight information (Requirements §1).
 * GET ?airport=DFW            → current conditions
 * GET ?airport=DFW&at=<ISO>   → forecast for that hour (current if it is near now)
 */
import { NextResponse } from "next/server";
import { WeatherRequest } from "@/lib/contracts";
import { fail, rateLimited, upstreamFailure } from "@/lib/http";
import { POLICIES } from "@/lib/rate-limit";
import { ForecastUnavailableError } from "@/lib/ports";
import { weather } from "@/lib/services";

export async function GET(request: Request) {
  const limited = rateLimited(request, POLICIES.general);
  if (limited) return limited;

  const params = new URL(request.url).searchParams;
  const parsed = WeatherRequest.safeParse({
    airport: params.get("airport")?.toUpperCase(),
    at: params.get("at") ?? undefined,
  });
  if (!parsed.success) {
    return fail(
      "VALIDATION_ERROR",
      "Provide a 3-letter airport code and, optionally, an ISO date-time",
      400,
    );
  }
  const { airport, at } = parsed.data;

  if (!weather) {
    return fail("WEATHER_UNAVAILABLE", "Weather is not available right now.", 503);
  }

  try {
    const result = await weather.conditions(airport, at ? new Date(at) : undefined);
    if (!result) {
      return fail("WEATHER_UNAVAILABLE", "No weather report for this airport.", 404);
    }
    return NextResponse.json(
      { weather: result },
      // Airport weather is the same for everyone and carries no user data.
      { headers: { "Cache-Control": "public, max-age=300" } },
    );
  } catch (cause) {
    if (cause instanceof ForecastUnavailableError) {
      return fail("FORECAST_OUT_OF_RANGE", cause.message, 404);
    }
    return upstreamFailure(
      "weather.conditions",
      cause,
      "WEATHER_UNAVAILABLE",
      "Weather is temporarily unavailable.",
    );
  }
}
