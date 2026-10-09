/**
 * AeroDataBox flight data adapter (via RapidAPI), implementing FlightRepository.
 *
 * Provider choice: AeroDataBox was picked by the team on 2026-10-06 because it
 * is the only option found with a real free tier (600 units/month, no card),
 * HTTPS, future schedules, and both flight-number and airport lookups. The
 * baseline documents leave the data source open, so this still needs to be
 * recorded in the Architecture Documentation.
 *
 * Search modes (UC1):
 *   flight number (+ date)        → GET /flights/number/{number}/{date}
 *   origin (+ destination) + date → GET /flights/airports/iata/{origin}/… departures
 *   destination + date            → GET /flights/airports/iata/{destination}/… arrivals
 *   date only                     → rejected: the provider cannot list every flight worldwide
 *
 * Destination country filter: optional (`destinationCountries`). The country
 * code is provider data that the shared Flight contract does not carry, so this
 * rule has to live in the adapter. Flights whose destination country is
 * unknown are excluded rather than guessed.
 *
 * Quota: the free plan is small, so responses are cached in memory for a few
 * minutes. On serverless this cache is per instance and best-effort only.
 */
import { Flight, type FlightSearchRequest } from "../contracts";
import { UnsupportedSearchError, type FlightRepository } from "../ports";
import { fetchWithRetry, UpstreamError } from "./fetch-with-retry";

const HOST = "aerodatabox.p.rapidapi.com";
const CACHE_TTL_MS = 3 * 60 * 1000;
const CACHE_MAX_ENTRIES = 200;

/* ------------------------------------------------- provider response shapes */
// Only the fields this adapter reads. Every field is treated as possibly absent;
// the final Flight.safeParse is the real gate.

interface AdbTime {
  utc?: string; // e.g. "2026-10-07 14:05Z"
  local?: string; // e.g. "2026-10-07 09:05-05:00"
}
interface AdbMovement {
  airport?: { iata?: string | null; countryCode?: string | null };
  scheduledTime?: AdbTime;
}
interface AdbFlight {
  number?: string; // e.g. "AA 1234"
  status?: string;
  airline?: { name?: string; iata?: string | null };
  departure?: AdbMovement;
  arrival?: AdbMovement;
}
interface AdbFids {
  departures?: AdbFlight[];
  arrivals?: AdbFlight[];
}

/* ------------------------------------------------------------------ mapping */

/** A contract Flight plus the provider data the adapter still needs. */
interface Mapped {
  flight: Flight;
  destinationCountry?: string;
}

/**
 * Provider status → contract status. Anything before wheels-up counts as
 * "scheduled", which is what UC2 needs ("scheduled and has not departed").
 */
function mapStatus(status: string | undefined): Flight["status"] {
  switch (status) {
    case "Departed":
    case "EnRoute":
    case "Approaching":
      return "departed";
    case "Arrived":
      return "arrived";
    case "Canceled":
    case "CanceledUncertain":
      return "cancelled";
    case "Diverted":
      return "diverted";
    default:
      // Unknown, Expected, CheckIn, Boarding, GateClosed, Delayed
      return "scheduled";
  }
}

function toIso(value: string | undefined): string | undefined {
  if (!value) return undefined;
  const date = new Date(value.replace(" ", "T"));
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
}

/**
 * Ids are derived, not stored: number + local departure date + origin is
 * unique and lets findById re-query the provider without a database.
 */
const makeId = (flightNumber: string, dateLocal: string, origin: string) =>
  `${flightNumber}_${dateLocal}_${origin}`;

const ID_PATTERN = /^([A-Z0-9]{2}\d{1,4})_(\d{4}-\d{2}-\d{2})_([A-Z]{3})$/;

/**
 * Airport (FIDS) responses omit the queried airport from its own side of the
 * leg, so the caller passes it in as `known`.
 */
function toFlight(
  raw: AdbFlight,
  known: { origin?: string; destination?: string } = {},
): Mapped | null {
  const flightNumber = raw.number?.replace(/\s+/g, "").toUpperCase();
  const origin = raw.departure?.airport?.iata ?? known.origin;
  const destination = raw.arrival?.airport?.iata ?? known.destination;
  const dateLocal = raw.departure?.scheduledTime?.local?.slice(0, 10);
  if (!flightNumber || !origin || !destination || !dateLocal) return null;

  const parsed = Flight.safeParse({
    id: makeId(flightNumber, dateLocal, origin),
    flightNumber,
    airline: raw.airline?.name ?? raw.airline?.iata ?? "Unknown airline",
    origin,
    destination,
    scheduledDeparture: toIso(raw.departure?.scheduledTime?.utc),
    scheduledArrival: toIso(raw.arrival?.scheduledTime?.utc),
    status: mapStatus(raw.status),
  });
  // Records the contract can't represent (e.g. no IATA code) are skipped, not guessed.
  if (!parsed.success) return null;
  return {
    flight: parsed.data,
    destinationCountry: raw.arrival?.airport?.countryCode?.toUpperCase(),
  };
}

/* -------------------------------------------------------------------- cache */

class TtlCache<T> {
  private entries = new Map<string, { expires: number; value: T }>();

  get(key: string): T | undefined {
    const hit = this.entries.get(key);
    if (!hit) return undefined;
    if (hit.expires < Date.now()) {
      this.entries.delete(key);
      return undefined;
    }
    return hit.value;
  }

  set(key: string, value: T) {
    if (this.entries.size >= CACHE_MAX_ENTRIES) {
      // Map preserves insertion order — drop the oldest.
      const oldest = this.entries.keys().next().value;
      if (oldest !== undefined) this.entries.delete(oldest);
    }
    this.entries.set(key, { expires: Date.now() + CACHE_TTL_MS, value });
  }
}

/* ------------------------------------------------------------------ adapter */

const todayUtc = () => new Date().toISOString().slice(0, 10);

export function createAeroDataBoxFlights(
  apiKey: string,
  { destinationCountries }: { destinationCountries?: readonly string[] } = {},
): FlightRepository {
  const responses = new TtlCache<Mapped[]>();
  const byId = new TtlCache<Mapped>();

  const permitted = (m: Mapped) =>
    !destinationCountries ||
    (m.destinationCountry !== undefined &&
      destinationCountries.includes(m.destinationCountry));

  async function get<T>(path: string): Promise<T | null> {
    const res = await fetchWithRetry(`https://${HOST}${path}`, {
      headers: { "X-RapidAPI-Key": apiKey, "X-RapidAPI-Host": HOST },
      cache: "no-store",
    });
    // 204 = provider found nothing. A normal outcome (UC1), not an error.
    if (res.status === 204) return null;
    try {
      return (await res.json()) as T;
    } catch {
      throw new UpstreamError(`Unparseable response from ${path.split("?")[0]}`);
    }
  }

  /** Fetches, maps and caches one provider call. */
  async function load(
    path: string,
    pick: (body: unknown) => AdbFlight[],
    known?: { origin?: string; destination?: string },
  ): Promise<Mapped[]> {
    const cached = responses.get(path);
    if (cached) return cached;

    const body = await get<unknown>(path);
    const mapped = (body ? pick(body) : [])
      .map((raw) => toFlight(raw, known))
      .filter((m): m is Mapped => m !== null);

    responses.set(path, mapped);
    for (const m of mapped) byId.set(m.flight.id, m);
    return mapped;
  }

  const byNumber = (flightNumber: string, date: string) =>
    load(
      `/flights/number/${encodeURIComponent(flightNumber)}/${date}?dateLocalRole=Departure`,
      (body) => (Array.isArray(body) ? (body as AdbFlight[]) : []),
    );

  /** A full local day at one airport. The provider caps the window per plan (12h is typical), so two calls. */
  async function byAirport(
    airport: string,
    date: string,
    direction: "Departure" | "Arrival",
  ): Promise<Mapped[]> {
    const query =
      `?direction=${direction}&withLeg=true&withCodeshared=false` +
      `&withCargo=false&withPrivate=false&withCancelled=true`;
    const key = direction === "Departure" ? "departures" : "arrivals";
    const windows = [
      [`${date}T00:00`, `${date}T11:59`],
      [`${date}T12:00`, `${date}T23:59`],
    ];

    const halves = await Promise.all(
      windows.map(([from, to]) =>
        load(
          `/flights/airports/iata/${encodeURIComponent(airport)}/${from}/${to}${query}`,
          (body) => (body as AdbFids)[key] ?? [],
          direction === "Departure" ? { origin: airport } : { destination: airport },
        ),
      ),
    );
    return halves.flat();
  }

  return {
    async search(c: FlightSearchRequest) {
      const date = c.date ?? todayUtc();

      let results: Mapped[];
      if (c.flightNumber) {
        results = await byNumber(c.flightNumber, date);
      } else if (c.origin) {
        results = await byAirport(c.origin, date, "Departure");
      } else if (c.destination) {
        results = await byAirport(c.destination, date, "Arrival");
      } else {
        throw new UnsupportedSearchError(
          "Add a flight number or an airport to search by date.",
        );
      }

      const seen = new Set<string>();
      const matches = results.filter(
        ({ flight: f }) =>
          (!c.origin || f.origin === c.origin) &&
          (!c.destination || f.destination === c.destination) &&
          !seen.has(f.id) &&
          seen.add(f.id),
      );

      const allowed = matches.filter(permitted);
      // The user asked for a destination we exclude — say so, not "No Flights Found".
      if (c.destination && matches.length > 0 && allowed.length === 0) {
        throw new UnsupportedSearchError("Only domestic destinations are supported.");
      }
      return allowed.map((m) => m.flight);
    },

    async findById(id: string) {
      let found = byId.get(id);
      if (!found) {
        const match = ID_PATTERN.exec(id);
        if (!match) return null;
        const [, flightNumber, date] = match;
        found = (await byNumber(flightNumber, date)).find((m) => m.flight.id === id);
      }
      return found && permitted(found) ? found.flight : null;
    },
  };
}
