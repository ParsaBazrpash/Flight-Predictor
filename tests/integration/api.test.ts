import { describe, expect, it } from "vitest";
import {
  AccuracyResponse,
  FlightSearchResponse,
  HistoryResponse,
  PredictResponse,
} from "@/lib/contracts";
import { GET as accuracy } from "@/app/api/accuracy/route";
import { POST as assistant } from "@/app/api/assistant/route";
import { POST as search } from "@/app/api/flights/search/route";
import { POST as history } from "@/app/api/history/route";
import { POST as predict } from "@/app/api/predict/route";
import { GET as weather } from "@/app/api/weather/route";
import { get, postJson } from "../helpers";

async function ndjson(response: Response) {
  const text = await response.text();
  return text
    .split("\n")
    .filter((line) => line.trim())
    .map((line) => JSON.parse(line) as { type: string });
}

describe("flight search", () => {
  it("returns Dallas departures and an empty list when nothing matches", async () => {
    const found = await search(postJson("http://localhost/api/flights/search", { origin: "DFW" }));
    expect(found.status).toBe(200);
    const body = await found.json();
    expect(FlightSearchResponse.safeParse(body).success).toBe(true);
    expect(body.flights.map((flight: { flightNumber: string }) => flight.flightNumber).sort()).toEqual([
      "AA1234",
      "DL456",
      "UA890",
    ]);

    const none = await search(postJson("http://localhost/api/flights/search", { destination: "XXX" }));
    expect(none.status).toBe(200);
    expect(await none.json()).toEqual({ flights: [] });
  });

  it("rejects an origin outside Dallas and a body that is not a search", async () => {
    const outside = await search(postJson("http://localhost/api/flights/search", { origin: "JFK" }));
    expect(outside.status).toBe(400);
    expect(await outside.json()).toMatchObject({
      error: { code: "VALIDATION_ERROR", message: expect.stringMatching(/Dallas/) },
    });

    const empty = await search(postJson("http://localhost/api/flights/search", {}));
    expect(empty.status).toBe(400);

    const broken = await search(postJson("http://localhost/api/flights/search", "{"));
    expect(broken.status).toBe(400);
    expect(await broken.json()).toMatchObject({
      error: { message: "Request body must be valid JSON" },
    });
  });

  it("stops a client that exceeds the flight lookup limit", async () => {
    const ip = "198.51.100.77";
    for (let i = 0; i < 20; i += 1) {
      const response = await search(postJson("http://localhost/api/flights/search", { origin: "DFW" }, ip));
      expect(response.status).toBe(200);
    }
    const limited = await search(postJson("http://localhost/api/flights/search", { origin: "DFW" }, ip));
    expect(limited.status).toBe(429);
    expect(limited.headers.get("Retry-After")).toMatch(/^\d+$/);
    expect(await limited.json()).toMatchObject({ error: { code: "RATE_LIMITED" } });
  });
});

describe("prediction", () => {
  it("predicts a scheduled flight, records it, and returns the actual status once departed", async () => {
    const before = await (await accuracy(get("http://localhost/api/accuracy"))).json();

    const scheduled = await predict(postJson("http://localhost/api/predict", { flightId: "f-1" }));
    expect(scheduled.status).toBe(200);
    const body = await scheduled.json();
    expect(PredictResponse.safeParse(body).success).toBe(true);
    expect(body).toMatchObject({
      kind: "prediction",
      prediction: { flightId: "f-1", delayProbability: 0.66, modelVersion: "mock-0.0.0" },
    });

    const after = await (await accuracy(get("http://localhost/api/accuracy"))).json();
    expect(AccuracyResponse.safeParse(after).success).toBe(true);
    expect(after.pending).toBe(before.pending + 1);

    const departed = await predict(postJson("http://localhost/api/predict", { flightId: "f-3" }));
    expect(await departed.json()).toEqual({ kind: "actual", flightId: "f-3", status: "departed" });
    const still = await (await accuracy(get("http://localhost/api/accuracy"))).json();
    expect(still.pending).toBe(after.pending);
  });

  it("uses the id returned by search", async () => {
    const listed = await (
      await search(postJson("http://localhost/api/flights/search", { flightNumber: "UA890" }))
    ).json();
    const id = listed.flights[0].id as string;
    const response = await predict(postJson("http://localhost/api/predict", { flightId: id }));
    expect(response.status).toBe(200);
    expect((await response.json()).prediction.flightId).toBe(id);
  });

  it("reports an unknown flight and a missing id", async () => {
    const missing = await predict(postJson("http://localhost/api/predict", { flightId: "no-such-flight" }));
    expect(missing.status).toBe(404);
    expect(await missing.json()).toMatchObject({ error: { code: "FLIGHT_NOT_FOUND" } });

    const invalid = await predict(postJson("http://localhost/api/predict", {}));
    expect(invalid.status).toBe(400);
  });
});

describe("history, weather, and accuracy", () => {
  it("returns historical trends for a filter", async () => {
    const response = await history(postJson("http://localhost/api/history", { origin: "DFW" }));
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(HistoryResponse.safeParse(body).success).toBe(true);
    expect(body.sampleSize).toBeGreaterThan(0);

    const empty = await history(postJson("http://localhost/api/history", {}));
    expect(empty.status).toBe(400);
  });

  it("reports weather as unavailable without a provider key", async () => {
    const missing = await weather(get("http://localhost/api/weather?airport=DFW"));
    expect(missing.status).toBe(503);
    expect(await missing.json()).toMatchObject({ error: { code: "WEATHER_UNAVAILABLE" } });

    const invalid = await weather(get("http://localhost/api/weather?airport=dallas"));
    expect(invalid.status).toBe(400);
    expect(await invalid.json()).toMatchObject({ error: { code: "VALIDATION_ERROR" } });
  });
});

describe("assistant", () => {
  it("falls back to flight search when no model is configured", async () => {
    const response = await assistant(
      postJson("http://localhost/api/assistant", {
        messages: [{ role: "user", content: "Will AA1234 be delayed?" }],
      }),
    );
    expect(response.headers.get("Content-Type")).toMatch(/ndjson/);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    const events = await ndjson(response);
    expect(events.map((event) => event.type)).toEqual(["fallback", "done"]);
  });

  it("rejects a question that is empty once invisible characters are removed", async () => {
    const response = await assistant(
      postJson("http://localhost/api/assistant", {
        messages: [{ role: "user", content: "\u200b" }],
      }),
    );
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      error: { message: "Ask a question about a flight." },
    });
  });

  it("rejects a question over the character limit", async () => {
    const response = await assistant(
      postJson("http://localhost/api/assistant", {
        messages: [{ role: "user", content: "a".repeat(501) }],
      }),
    );
    expect(response.status).toBe(400);
  });
});
