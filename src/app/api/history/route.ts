/** Historical Trends. */
import { NextResponse } from "next/server";
import { HistoryRequest } from "@/lib/contracts";
import { parseBody, rateLimited, upstreamFailure } from "@/lib/http";
import { POLICIES } from "@/lib/rate-limit";
import { history } from "@/lib/services";

export async function POST(request: Request) {
  const limited = rateLimited(request, POLICIES.general);
  if (limited) return limited;

  const parsed = await parseBody(request, HistoryRequest);
  if (!parsed.ok) return parsed.response;

  try {
    return NextResponse.json(await history.aggregate(parsed.data));
  } catch (cause) {
    return upstreamFailure(
      "history.aggregate",
      cause,
      "HISTORY_UNAVAILABLE",
      "Historical analytics are temporarily unavailable.",
    );
  }
}
