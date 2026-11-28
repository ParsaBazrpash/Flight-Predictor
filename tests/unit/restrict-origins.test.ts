import { describe, expect, it } from "vitest";
import type { Flight, FlightSearchRequest } from "@/lib/contracts";
import { UnsupportedSearchError, type FlightRepository } from "@/lib/ports";
import { restrictOrigins } from "@/lib/restrict-origins";
import { SERVICE_AREA } from "@/lib/service-area";
import { sampleFlight } from "../helpers";

function repo(flights: Flight[]): FlightRepository & { calls: FlightSearchRequest[] } {
  const calls: FlightSearchRequest[] = [];
  return {
    calls,
    async search(criteria) {
      calls.push(criteria);
      return flights.filter(
        (flight) =>
          (!criteria.origin || flight.origin === criteria.origin) &&
          (!criteria.destination || flight.destination === criteria.destination) &&
          (!criteria.flightNumber || flight.flightNumber === criteria.flightNumber),
      );
    },
    async findById(id) {
      return flights.find((flight) => flight.id === id) ?? null;
    },
  };
}

describe("SERVICE_AREA", () => {
  it("covers Dallas departures to the United States", () => {
    expect(SERVICE_AREA.origins).toEqual(["DFW", "DAL"]);
    expect(SERVICE_AREA.destinationCountries).toEqual(["US"]);
    expect(SERVICE_AREA.originLabel).toBe("Dallas");
  });
});

describe("restrictOrigins", () => {
  const dfw = sampleFlight();
  const dal = sampleFlight({ id: "dal", flightNumber: "AA200", origin: "DAL" });
  const jfk = sampleFlight({ id: "jfk", flightNumber: "AA300", origin: "JFK" });

  it("rejects an origin outside the service area before searching", async () => {
    const inner = repo([dfw, dal, jfk]);
    const flights = restrictOrigins(inner, SERVICE_AREA.origins, SERVICE_AREA.originLabel);
    await expect(flights.search({ origin: "JFK" })).rejects.toBeInstanceOf(UnsupportedSearchError);
    await expect(flights.search({ origin: "JFK" })).rejects.toThrow(/Dallas/);
    expect(inner.calls).toHaveLength(0);
  });

  it("searches every allowed origin when the caller leaves origin out", async () => {
    const inner = repo([dfw, dal, jfk]);
    const flights = restrictOrigins(inner, SERVICE_AREA.origins, SERVICE_AREA.originLabel);
    const found = await flights.search({ destination: "ORD" });
    expect(found.map((flight) => flight.id).sort()).toEqual(["dal", "f-test"]);
    expect(inner.calls.map((call) => call.origin).sort()).toEqual(["DAL", "DFW"]);
  });

  it("drops other origins from a flight-number search", async () => {
    const inner = repo([dfw, jfk]);
    const flights = restrictOrigins(inner, SERVICE_AREA.origins, SERVICE_AREA.originLabel);
    const found = await flights.search({ flightNumber: "AA1234" });
    expect(found).toEqual([dfw]);
    expect(inner.calls).toEqual([{ flightNumber: "AA1234" }]);
  });

  it("hides a flight whose origin is outside the area", async () => {
    const inner = repo([dfw, jfk]);
    const flights = restrictOrigins(inner, SERVICE_AREA.origins, SERVICE_AREA.originLabel);
    expect(await flights.findById("f-test")).toEqual(dfw);
    expect(await flights.findById("jfk")).toBeNull();
    expect(await flights.findById("missing")).toBeNull();
  });
});
