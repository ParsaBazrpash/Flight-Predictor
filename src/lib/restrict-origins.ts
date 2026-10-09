/**
 * Limits any FlightRepository to departures from a fixed set of airports.
 *
 * A wrapper rather than adapter logic, so the same rule applies to every data
 * source — the mocks included — and the adapters stay provider-only.
 */
import type { Flight, FlightSearchRequest } from "./contracts";
import { UnsupportedSearchError, type FlightRepository } from "./ports";

export function restrictOrigins(
  inner: FlightRepository,
  origins: readonly string[],
  label: string,
): FlightRepository {
  const allowed = (f: Flight) => origins.includes(f.origin);

  return {
    async search(c: FlightSearchRequest) {
      if (c.origin && !origins.includes(c.origin)) {
        throw new UnsupportedSearchError(
          `Only flights departing ${label} are supported.`,
        );
      }

      // A flight number already identifies the flight; just drop other origins.
      if (c.flightNumber) {
        return (await inner.search(c)).filter(allowed);
      }

      // No origin given → search every allowed airport.
      const searchOrigins = c.origin ? [c.origin] : origins;
      const results = await Promise.all(
        searchOrigins.map((origin) => inner.search({ ...c, origin })),
      );
      return results.flat().filter(allowed);
    },

    async findById(id: string) {
      const flight = await inner.findById(id);
      return flight && allowed(flight) ? flight : null;
    },
  };
}
