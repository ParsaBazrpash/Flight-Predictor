/**
 * Outbound HTTP for real adapters.
 *
 * Availability NFR 3 requires every external call to time out and retry with
 * backoff. Performance NFR 2 caps search and prediction at 5s, so the defaults
 * keep the worst case (2 attempts × 2s + backoff) inside that budget.
 */

export interface RetryOptions {
  timeoutMs?: number;
  retries?: number;
  backoffMs?: number;
}

/** Thrown for any upstream failure. The message is for server logs only. */
export class UpstreamError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = "UpstreamError";
  }
}

/** 429 and 5xx are worth retrying; any other 4xx will fail the same way again. */
const isRetryable = (status: number) => status === 429 || status >= 500;

export async function fetchWithRetry(
  url: string,
  init: RequestInit = {},
  { timeoutMs = 2000, retries = 1, backoffMs = 300 }: RetryOptions = {},
): Promise<Response> {
  let lastError: unknown;

  for (let attempt = 0; attempt <= retries; attempt++) {
    if (attempt > 0) {
      await new Promise((r) => setTimeout(r, backoffMs * 2 ** (attempt - 1)));
    }

    try {
      const res = await fetch(url, {
        ...init,
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (res.ok) return res;
      lastError = new UpstreamError(`HTTP ${res.status}`, res.status);
      if (!isRetryable(res.status)) break;
    } catch (cause) {
      // Network failure or timeout — both retryable.
      lastError = cause;
    }
  }

  throw lastError instanceof UpstreamError
    ? lastError
    : new UpstreamError(`Request failed: ${String(lastError)}`);
}
