// @vitest-environment jsdom
import "../dom";
import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import Home from "@/app/page";
import { LookupStateProvider } from "@/components/lookup-state";
import type { Flight } from "@/lib/contracts";
import { jsonResponse } from "../helpers";

const flight: Flight = {
  id: "f-1",
  flightNumber: "AA1234",
  airline: "American Airlines",
  origin: "DFW",
  destination: "ORD",
  scheduledDeparture: "2026-11-29T18:30:00.000Z",
  scheduledArrival: "2026-11-29T21:00:00.000Z",
  status: "scheduled",
};

function renderHome() {
  return render(
    <LookupStateProvider>
      <Home />
    </LookupStateProvider>,
  );
}

/** React listens for the input event, and uppercases as the user types. */
function typeIn(label: string, value: string) {
  const input = screen.getByLabelText(label) as HTMLInputElement;
  const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  setValue?.call(input, value);
  fireEvent.input(input, { target: { value } });
}

function submitSearch() {
  const form = screen.getByRole("button", { name: "Search Flight" }).closest("form");
  if (!form) throw new Error("search form missing");
  fireEvent.submit(form);
}

/** The flight number sits beside the route, so match the element that owns the text. */
function matches(value: string) {
  return (_content: string, element: Element | null) => element?.textContent === value;
}

function installFetch(handler: (url: string, init?: RequestInit) => Response) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => handler(String(input), init)),
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("flight lookup", () => {
  it("searches, then shows a delay probability with its label", async () => {
    const requests: { url: string; body?: unknown }[] = [];
    installFetch((url, init) => {
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;
      requests.push({ url, body });
      if (url.includes("/api/flights/search")) return jsonResponse({ flights: [flight] });
      if (url.includes("/api/predict")) {
        return jsonResponse({
          kind: "prediction",
          prediction: {
            predictionId: "p-1",
            flightId: flight.id,
            delayProbability: 0.1,
            explanation: {},
            modelVersion: "mock-0.0.0",
            generatedAt: "2026-11-28T18:00:00.000Z",
            cached: false,
          },
        });
      }
      return jsonResponse(
        { error: { code: "WEATHER_UNAVAILABLE", message: "Weather is not available right now." } },
        503,
      );
    });

    renderHome();
    typeIn("To", "ord");
    expect((screen.getByLabelText("To") as HTMLInputElement).value).toBe("ORD");
    submitSearch();

    expect(await screen.findByText((_, element) => element?.textContent === "AA1234 · DFW → ORD")).toBeTruthy();
    expect(requests.find((request) => request.url.includes("/api/flights/search"))?.body).toEqual({
      destination: "ORD",
    });
    fireEvent.click(screen.getByRole("button", { name: "Predict" }));
    expect(await screen.findByText("10%")).toBeTruthy();
    expect(screen.getByText(/Low · chance of departing 15\+ minutes late/)).toBeTruthy();
    expect(screen.getByText(/without a confidence score or contributing factors/)).toBeTruthy();
  });

  it("shows the empty state and a search error", async () => {
    installFetch((url) => {
      if (url.includes("/api/flights/search")) return jsonResponse({ flights: [] });
      return jsonResponse(
        { error: { code: "WEATHER_UNAVAILABLE", message: "Weather is not available right now." } },
        503,
      );
    });
    renderHome();
    typeIn("Flight number", "zz999");
    submitSearch();
    expect(await screen.findByRole("heading", { name: "No Flights Found" })).toBeTruthy();
  });

  it("shows the server's safe error", async () => {
    installFetch((url) => {
      if (url.includes("/api/flights/search")) {
        return jsonResponse(
          {
            error: {
              code: "UPSTREAM_UNAVAILABLE",
              message: "Flight search is temporarily unavailable. Please try again shortly.",
            },
          },
          503,
        );
      }
      return jsonResponse(
        { error: { code: "WEATHER_UNAVAILABLE", message: "Weather is not available right now." } },
        503,
      );
    });

    renderHome();
    typeIn("To", "ORD");
    submitSearch();
    expect((await screen.findByRole("alert")).textContent).toMatch(/temporarily unavailable/);
    expect(screen.queryByRole("heading", { name: "No Flights Found" })).toBeNull();
  });

  it("shows the actual status of a flight that has already departed", async () => {
    installFetch((url) => {
      if (url.includes("/api/flights/search")) {
        return jsonResponse({ flights: [{ ...flight, status: "departed" }] });
      }
      if (url.includes("/api/predict")) {
        return jsonResponse({ kind: "actual", flightId: flight.id, status: "departed" });
      }
      return jsonResponse(
        { error: { code: "WEATHER_UNAVAILABLE", message: "Weather is not available right now." } },
        503,
      );
    });

    renderHome();
    typeIn("To", "ORD");
    submitSearch();
    expect(await screen.findByText(matches("AA1234 · DFW → ORD"))).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Predict" }));
    expect(await screen.findByRole("heading", { name: "Actual status" })).toBeTruthy();
    expect(screen.getByText(/has already departed/)).toBeTruthy();
    expect(screen.getByText("Departed")).toBeTruthy();
  });
});
