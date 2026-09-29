/** UC3 — Historical Trends. */
import { NextResponse } from "next/server";
import { HistoryRequest } from "@/lib/contracts";
import { parseBody, upstreamFailure } from "@/lib/http";
import { history } from "@/lib/services";

export async function POST(request: Request) {
  const parsed = await parseBody(request, HistoryRequest);
  if (!parsed.ok) return parsed.response;

  try {
    return NextResponse.json(await history.aggregate(parsed.data));
  } catch (cause) {
    // UC3 exception: retrieval failure tells the user analytics are unavailable.
    return upstreamFailure(
      "history.aggregate",
      cause,
      "HISTORY_UNAVAILABLE",
      "Historical analytics are temporarily unavailable.",
    );
  }
}
