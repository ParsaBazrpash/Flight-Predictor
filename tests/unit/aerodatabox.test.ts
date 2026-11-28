import { afterEach, describe, expect, it, vi } from "vitest";
import { createAeroDataBoxFlights } from "@/lib/adapters/aerodatabox";
import { UpstreamError } from "@/lib/adapters/fetch-with-retry";
import { UnsupportedSearchError } from "@/lib/ports";
import { jsonResponse } from "../helpers";

const departure = {
  airport: { iata: "DFW" },
  scheduledTime: { utc: "2026-11-07 18:30Z", local: "2026-11-07 12:30-06:00" },
};
const arrival = {
  airport: { iata: "ORD", countryCode: "us" },
  scheduledTime: { utc: "2026-11-07 21:00Z", local: "2026-11-07 15:00-06:00" },
};

function rawFlight(over: Record<string, unknown> = {}) {
  return {
    number: "AA 1234",
    status: "Expected",
    airline: { name: "American Airlines" },
    departure,
    arrival,
    ...over,
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("AeroDataBox adapter", () => {
  it("maps a flight-number lookup into the contract and caches it", async () => {
    const fetchMock = vi.fn(async (url: string) => {
      void url;
      return jsonResponse([rawFlight()]);
    });
    vi.stubGlobal("fetch", fetchMock);
    const flights = createAeroDataBoxFlights("key", { destinationCountries: ["US"] });

    const found = await flights.search({ flightNumber: "AA1234", date: "2026-11-07" });
    expect(found).toEqual([
      {
        id: "AA1234_2026-11-07_DFW",
        flightNumber: "AA1234",
        airline: "American Airlines",
        origin: "DFW",
        destination: "ORD",
        scheduledDeparture: "2026-11-07T18:30:00.000Z",
        scheduledArrival: "2026-11-07T21:00:00.000Z",
        status: "scheduled",
      },
    ]);
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain("/flights/number/AA1234/2026-11-07");

    expect(await flights.findById("AA1234_2026-11-07_DFW")).toMatchObject({ flightNumber: "AA1234" });
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it.each([
    ["Departed", "departed"],
    ["EnRoute", "departed"],
    ["Arrived", "arrived"],
    ["Canceled", "cancelled"],
    ["CanceledUncertain", "cancelled"],
    ["Diverted", "diverted"],
    ["Boarding", "scheduled"],
    [undefined, "scheduled"],
  ] as const)("maps provider status %s to %s", async (provider, expected) => {
    vi.stubGlobal("fetch", async () => jsonResponse([rawFlight({ status: provider })]));
    const flights = createAeroDataBoxFlights("key");
    const [flight] = await flights.search({ flightNumber: "AA1234", date: "2026-11-07" });
    expect(flight?.status).toBe(expected);
  });

  it("treats an empty provider response as no flights", async () => {
    vi.stubGlobal("fetch", async () => jsonResponse(null, 204));
    const flights = createAeroDataBoxFlights("key");
    expect(await flights.search({ flightNumber: "AA1234", date: "2026-11-07" })).toEqual([]);
  });

  it("skips records the contract cannot represent", async () => {
    vi.stubGlobal("fetch", async () =>
      jsonResponse([rawFlight({ number: "not a flight" }), rawFlight({ arrival: { airport: {} } })]),
    );
    const flights = createAeroDataBoxFlights("key");
    expect(await flights.search({ flightNumber: "AA1234", date: "2026-11-07" })).toEqual([]);
  });

  it("keeps only destinations in the allowed countries", async () => {
    vi.stubGlobal("fetch", async () =>
      jsonResponse([
        rawFlight(),
        rawFlight({
          number: "AA 50",
          arrival: {
            airport: { iata: "YVR", countryCode: "CA" },
            scheduledTime: arrival.scheduledTime,
          },
        }),
      ]),
    );
    const flights = createAeroDataBoxFlights("key", { destinationCountries: ["US"] });
    const found = await flights.search({ flightNumber: "AA1234", date: "2026-11-07" });
    expect(found.map((flight) => flight.destination)).toEqual(["ORD"]);
  });

  it("says so when every match is outside the destination countries", async () => {
    vi.stubGlobal("fetch", async () =>
      jsonResponse({
        arrivals: [
          rawFlight({
            arrival: {
              airport: { iata: "YVR", countryCode: "CA" },
              scheduledTime: arrival.scheduledTime,
            },
          }),
        ],
      }),
    );
    const flights = createAeroDataBoxFlights("key", { destinationCountries: ["US"] });
    await expect(flights.search({ destination: "YVR", date: "2026-11-07" })).rejects.toBeInstanceOf(
      UnsupportedSearchError,
    );
  });

  it("loads both halves of an airport day and deduplicates", async () => {
    const fetchMock = vi.fn(async (url: string) => {
      if (url.includes("T00:00")) return jsonResponse({ departures: [rawFlight()] });
      return jsonResponse({ departures: [rawFlight()] });
    });
    vi.stubGlobal("fetch", fetchMock);
    const flights = createAeroDataBoxFlights("key", { destinationCountries: ["US"] });
    const found = await flights.search({ origin: "DFW", date: "2026-11-07" });
    expect(found).toHaveLength(1);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain("/flights/airports/iata/DFW/");
  });

  it("rejects a date with no flight number or airport", async () => {
    const flights = createAeroDataBoxFlights("key");
    await expect(flights.search({ date: "2026-11-07" })).rejects.toBeInstanceOf(UnsupportedSearchError);
  });

  it("looks up an id the cache does not hold", async () => {
    const fetchMock = vi.fn(async () => jsonResponse([rawFlight()]));
    vi.stubGlobal("fetch", fetchMock);
    const flights = createAeroDataBoxFlights("key", { destinationCountries: ["US"] });
    const found = await flights.findById("AA1234_2026-11-07_DFW");
    expect(found?.origin).toBe("DFW");
    expect(await flights.findById("not-an-id")).toBeNull();
  });

  it("hides a cached flight whose destination country is excluded", async () => {
    vi.stubGlobal("fetch", async () =>
      jsonResponse([
        rawFlight({
          arrival: {
            airport: { iata: "YVR", countryCode: "CA" },
            scheduledTime: arrival.scheduledTime,
          },
        }),
      ]),
    );
    const flights = createAeroDataBoxFlights("key", { destinationCountries: ["US"] });
    expect(await flights.findById("AA1234_2026-11-07_DFW")).toBeNull();
  });

  it("refuses an unreadable body without returning it", async () => {
    vi.stubGlobal(
      "fetch",
      async () => new Response("not-json", { status: 200, headers: { "Content-Type": "text/plain" } }),
    );
    const flights = createAeroDataBoxFlights("key");
    await expect(flights.search({ flightNumber: "AA1234", date: "2026-11-07" })).rejects.toBeInstanceOf(
      UpstreamError,
    );
  });
});
