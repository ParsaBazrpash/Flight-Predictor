/**
 * Shared request/response helpers for route handlers.
 *
 * Security NFR 4 requires that errors never disclose system internals. Handlers
 * therefore return a stable `ApiErrorCode` plus a user-safe message; the
 * underlying exception is logged server-side and never serialized to the client.
 */
import { NextResponse } from "next/server";
import type { z } from "zod";
import type { ApiErrorCode } from "./contracts";
import { checkRate, type RatePolicy } from "./rate-limit";

export function fail(code: ApiErrorCode, message: string, status: number) {
  return NextResponse.json({ error: { code, message } }, { status });
}

/**
 * Counts the request against `policy`. Returns a ready-to-return 429 when the
 * client is over its limit, or null to carry on.
 */
export function rateLimited(request: Request, policy: RatePolicy) {
  const result = checkRate(request, policy);
  if (result.ok) return null;
  const response = fail("RATE_LIMITED", result.message, 429);
  response.headers.set("Retry-After", String(result.retryAfterSeconds));
  return response;
}

/**
 * Parses and validates a JSON body against `schema`.
 * Returns either the typed data or a ready-to-return 400 response.
 */
export async function parseBody<T extends z.ZodType>(
  request: Request,
  schema: T,
): Promise<
  { ok: true; data: z.infer<T> } | { ok: false; response: NextResponse }
> {
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return {
      ok: false,
      response: fail("VALIDATION_ERROR", "Request body must be valid JSON", 400),
    };
  }

  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    // Zod messages describe the caller's input, not our internals — safe to return.
    const message =
      parsed.error.issues[0]?.message ?? "Request did not match the expected shape";
    return { ok: false, response: fail("VALIDATION_ERROR", message, 400) };
  }
  return { ok: true, data: parsed.data };
}

/** Logs the real cause server-side and returns a generic client-facing error. */
export function upstreamFailure(
  context: string,
  cause: unknown,
  code: ApiErrorCode,
  message: string,
) {
  console.error(`[${context}]`, cause);
  return fail(code, message, 503);
}
