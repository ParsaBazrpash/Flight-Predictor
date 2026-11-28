import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { fail, parseBody, rateLimited, upstreamFailure } from "@/lib/http";
import { checkRate, POLICIES, type RatePolicy } from "@/lib/rate-limit";
import { ApiError } from "@/lib/contracts";

const policy: RatePolicy = {
  name: "unit-window",
  windows: [{ limit: 2, ms: 10_000 }],
};

function requestFrom(ip: string) {
  return new Request("http://localhost/api/test", {
    headers: { "x-forwarded-for": ip },
  });
}

describe("checkRate", () => {
  it("allows requests inside every window and rejects the next one", () => {
    const ip = "198.51.100.10";
    const now = Date.parse("2026-11-07T18:00:00.000Z");
    expect(checkRate(requestFrom(ip), policy, now).ok).toBe(true);
    expect(checkRate(requestFrom(ip), policy, now + 1_000).ok).toBe(true);
    const blocked = checkRate(requestFrom(ip), policy, now + 1_500);
    expect(blocked).toMatchObject({ ok: false, retryAfterSeconds: 9 });
    if (!blocked.ok) {
      expect(blocked.message).toMatch(/9 seconds/);
      expect(blocked.message).not.toContain(ip);
    }
  });

  it("keeps clients on separate windows", () => {
    const now = Date.parse("2026-11-07T19:00:00.000Z");
    const separate: RatePolicy = { name: "unit-clients", windows: [{ limit: 1, ms: 10_000 }] };
    expect(checkRate(requestFrom("198.51.100.11"), separate, now).ok).toBe(true);
    expect(checkRate(requestFrom("198.51.100.12"), separate, now).ok).toBe(true);
    expect(checkRate(requestFrom("198.51.100.11"), separate, now + 1).ok).toBe(false);
  });

  it("stops everyone once the daily total is spent", () => {
    const daily: RatePolicy = {
      name: "unit-daily",
      windows: [{ limit: 100, ms: 60_000 }],
      dailyTotal: 2,
    };
    const now = Date.parse("2026-11-07T12:00:00.000Z");
    expect(checkRate(requestFrom("198.51.100.21"), daily, now).ok).toBe(true);
    expect(checkRate(requestFrom("198.51.100.22"), daily, now + 1).ok).toBe(true);
    const blocked = checkRate(requestFrom("198.51.100.23"), daily, now + 2);
    expect(blocked.ok).toBe(false);
    if (!blocked.ok) expect(blocked.message).toMatch(/tomorrow/);
  });

  it("opens a new daily total after UTC midnight", () => {
    const daily: RatePolicy = {
      name: "unit-daily-reset",
      windows: [{ limit: 100, ms: 60_000 }],
      dailyTotal: 1,
    };
    expect(checkRate(requestFrom("198.51.100.31"), daily, Date.parse("2026-11-07T23:00:00.000Z")).ok).toBe(
      true,
    );
    expect(checkRate(requestFrom("198.51.100.32"), daily, Date.parse("2026-11-08T00:30:00.000Z")).ok).toBe(
      true,
    );
  });
});

describe("POLICIES", () => {
  it("caps the assistant, flight lookups, and general reads", () => {
    expect(POLICIES.assistant.windows.map((w) => w.limit)).toEqual([8, 60]);
    expect(POLICIES.assistant.dailyTotal).toBe(1000);
    expect(POLICIES.flights.windows.map((w) => w.limit)).toEqual([20, 200]);
    expect(POLICIES.general.windows).toEqual([{ limit: 60, ms: 60_000 }]);
  });
});

describe("http helpers", () => {
  it("returns a stable error shape", async () => {
    const response = fail("FLIGHT_NOT_FOUND", "That flight could not be found.", 404);
    expect(response.status).toBe(404);
    const body = await response.json();
    expect(ApiError.safeParse(body).success).toBe(true);
    expect(body).toEqual({
      error: { code: "FLIGHT_NOT_FOUND", message: "That flight could not be found." },
    });
  });

  it("turns a limited client into 429 with Retry-After", async () => {
    const limited: RatePolicy = { name: "unit-http", windows: [{ limit: 1, ms: 5_000 }] };
    const ip = "198.51.100.40";
    expect(rateLimited(requestFrom(ip), limited)).toBeNull();
    const response = rateLimited(requestFrom(ip), limited);
    expect(response?.status).toBe(429);
    expect(response?.headers.get("Retry-After")).toMatch(/^\d+$/);
    const body = await response!.json();
    expect(body.error.code).toBe("RATE_LIMITED");
  });

  it("parses a valid body and rejects malformed JSON and schema misses", async () => {
    const schema = z.object({ flightId: z.string().min(1) });
    const ok = await parseBody(
      new Request("http://localhost", { method: "POST", body: JSON.stringify({ flightId: "f-1" }) }),
      schema,
    );
    expect(ok).toEqual({ ok: true, data: { flightId: "f-1" } });

    const broken = await parseBody(
      new Request("http://localhost", { method: "POST", body: "{" }),
      schema,
    );
    expect(broken.ok).toBe(false);
    if (!broken.ok) {
      expect(broken.response.status).toBe(400);
      expect(await broken.response.json()).toMatchObject({
        error: { code: "VALIDATION_ERROR", message: "Request body must be valid JSON" },
      });
    }

    const invalid = await parseBody(
      new Request("http://localhost", { method: "POST", body: JSON.stringify({ flightId: "" }) }),
      schema,
    );
    expect(invalid.ok).toBe(false);
    if (!invalid.ok) expect(invalid.response.status).toBe(400);
  });

  it("logs the real cause and returns only the safe message", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const response = upstreamFailure(
      "predict.generate",
      new Error("secret socket 10.1.2.3"),
      "PREDICTION_UNAVAILABLE",
      "Predictions are temporarily unavailable.",
    );
    expect(error).toHaveBeenCalledWith("[predict.generate]", expect.any(Error));
    expect(response.status).toBe(503);
    const body = await response.json();
    expect(JSON.stringify(body)).not.toContain("10.1.2.3");
    expect(body.error).toEqual({
      code: "PREDICTION_UNAVAILABLE",
      message: "Predictions are temporarily unavailable.",
    });
  });
});
