import type { Flight } from "@/lib/contracts";

let octet = 0;

/** A fresh client address so rate-limit windows do not leak between cases. */
export function clientIp() {
  octet = (octet % 250) + 1;
  return `203.0.113.${octet}`;
}

export function postJson(url: string, body: unknown, ip = clientIp()) {
  return new Request(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-forwarded-for": ip,
    },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

export function get(url: string, ip = clientIp()) {
  return new Request(url, { headers: { "x-forwarded-for": ip } });
}

export async function readBody(response: Response) {
  return response.json() as Promise<Record<string, unknown>>;
}

export function sampleFlight(over: Partial<Flight> = {}): Flight {
  return {
    id: "f-test",
    flightNumber: "AA1234",
    airline: "American Airlines",
    origin: "DFW",
    destination: "ORD",
    // 12:30 at Dallas (CST) on a Saturday.
    scheduledDeparture: "2026-11-07T18:30:00.000Z",
    scheduledArrival: "2026-11-07T21:00:00.000Z",
    status: "scheduled",
    ...over,
  };
}

export function jsonResponse(body: unknown, status = 200) {
  return new Response(status === 204 ? null : JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}
