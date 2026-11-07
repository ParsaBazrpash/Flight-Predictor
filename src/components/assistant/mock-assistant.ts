/**
 * Scripted stand-in for the UC5 LLM agent — UI exploration only.
 *
 * Runs entirely in the browser: no network, no LLM, nothing stored. Each
 * scenario exists to exercise one state the real assistant must handle
 * (Requirements Doc, UC5 normal flow + exceptions; UC2 departed exception).
 *
 * Mock predictions mirror what the current model can actually produce: a delay
 * probability only. `explanation` is deliberately empty — the model has no
 * per-flight factors, and UC5 forbids fabricating them.
 */
import type { Flight, PredictResponse } from "@/lib/contracts";
import type { Block } from "./types";

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

/** Rounded to the next 5 minutes so times look like real schedules. */
function at(offsetMs: number) {
  const t = Date.now() + offsetMs;
  return new Date(Math.ceil(t / (5 * 60 * 1000)) * 5 * 60 * 1000).toISOString();
}

function flight(
  id: string,
  flightNumber: string,
  airline: string,
  origin: string,
  destination: string,
  departIn: number,
  durationH: number,
  status: Flight["status"] = "scheduled",
): Flight {
  return {
    id,
    flightNumber,
    airline,
    origin,
    destination,
    scheduledDeparture: at(departIn),
    scheduledArrival: at(departIn + durationH * HOUR),
    status,
  };
}

export const MOCK_FLIGHTS = {
  aa1234: flight("m-1", "AA1234", "American Airlines", "DFW", "ORD", DAY + 2 * HOUR, 2.5),
  aa2210: flight("m-2", "AA2210", "American Airlines", "DFW", "DEN", DAY + 5 * HOUR, 2),
  ua890: flight("m-3", "UA890", "United Airlines", "DFW", "DEN", DAY + 9 * HOUR, 2),
  nk301: flight("m-4", "NK301", "Spirit Airlines", "DFW", "DEN", DAY + 13 * HOUR, 2),
  dl456: flight("m-5", "DL456", "Delta Air Lines", "DFW", "ATL", -3 * HOUR, 2, "departed"),
  wn100: flight("m-6", "WN100", "Southwest Airlines", "DAL", "HOU", DAY + 3 * HOUR, 1),
};

const PROBABILITY: Record<string, number> = {
  "m-1": 0.47,
  "m-2": 0.18,
  "m-3": 0.31,
  "m-4": 0.68,
};

function predictionFor(f: Flight): PredictResponse {
  if (f.status !== "scheduled") {
    return { kind: "actual", flightId: f.id, status: f.status, actualDelayMinutes: 22 };
  }
  return {
    kind: "prediction",
    prediction: {
      predictionId: `p-${f.id}`,
      flightId: f.id,
      delayProbability: PROBABILITY[f.id] ?? 0.25,
      // Required by the contract, but not modeled yet — never displayed.
      cancellationProbability: 0,
      diversionProbability: 0,
      explanation: {},
      modelVersion: "mock",
      generatedAt: new Date().toISOString(),
      cached: false,
    },
  };
}

/** Starter prompts — each one walks a different UC5 path. */
export const SUGGESTIONS = [
  "Will AA1234 to Chicago be delayed tomorrow?",
  "Show flights to Denver tomorrow",
  "Will my flight be cancelled?",
  "What happened to DL456?",
];

/** Extra demo prompts for the exception states. */
export const DEMO_PROMPTS = [
  "Is it going to be late?",
  "Check XY999",
  "Check WN100 from Love Field",
  "Simulate assistant outage",
];

export interface Reply {
  /** Streamed word by word. */
  text: string;
  /** Rendered after the text finishes, like tool results arriving. */
  blocks: Block[];
}

const FLIGHT_NUMBER = /\b([A-Z0-9]{2})\s?(\d{1,4})\b/i;

/** Pick a scripted reply for the user's message. */
export function respond(input: string): Reply {
  const q = input.toLowerCase();

  if (q.includes("outage") || q.includes("offline")) {
    return { text: "", blocks: [{ type: "fallback" }] };
  }

  if (/\bcancel|divert|how long|how many minutes|duration/.test(q)) {
    return {
      text:
        "I can't predict cancellations, diversions or how long a delay might last yet — the model currently only estimates whether a flight will leave 15 or more minutes late. I can check that for you if you tell me the flight number or route.",
      blocks: [
        {
          type: "clarify",
          options: ["Will AA1234 be delayed?", "Show flights to Denver tomorrow"],
        },
      ],
    };
  }

  if (/\bwhy\b|reason|because|factor/.test(q)) {
    return {
      text:
        "The model doesn't return reasons for individual flights, so I can't say what's driving this estimate. I'd rather not guess. The probability itself is the model's full output.",
      blocks: [],
    };
  }

  const match = input.match(FLIGHT_NUMBER);
  if (match) {
    const number = `${match[1]}${match[2]}`.toUpperCase();
    const found = Object.values(MOCK_FLIGHTS).find((f) => f.flightNumber === number);

    if (!found) {
      return {
        text: `I couldn't find flight ${number} departing from Dallas. Check the number, or ask me to search by destination and date instead.`,
        blocks: [],
      };
    }
    if (found.origin !== "DFW") {
      return {
        text: `I found ${found.flightNumber} from ${found.origin}, but delay predictions currently cover departures from DFW only. I can't give you an estimate for this flight.`,
        blocks: [{ type: "flights", flights: [found] }],
      };
    }
    if (found.status !== "scheduled") {
      return {
        text: `${found.flightNumber} has already departed, so there's nothing to predict. Here's its actual status:`,
        blocks: [{ type: "prediction", flight: found, result: predictionFor(found) }],
      };
    }
    return {
      text: `Here's the delay estimate for ${found.flightNumber}, ${found.origin} to ${found.destination}. This is the chance it leaves 15 or more minutes late.`,
      blocks: [{ type: "prediction", flight: found, result: predictionFor(found) }],
    };
  }

  if (q.includes("denver") || q.includes("den")) {
    const flights = [MOCK_FLIGHTS.aa2210, MOCK_FLIGHTS.ua890, MOCK_FLIGHTS.nk301];
    return {
      text: `I found ${flights.length} flights from DFW to Denver tomorrow. Pick one to see its delay estimate.`,
      blocks: [{ type: "flights", flights }],
    };
  }

  if (q.includes("chicago") || q.includes("ord")) {
    const f = MOCK_FLIGHTS.aa1234;
    return {
      text: `I found ${f.flightNumber} from DFW to Chicago O'Hare tomorrow. This is the chance it leaves 15 or more minutes late.`,
      blocks: [{ type: "prediction", flight: f, result: predictionFor(f) }],
    };
  }

  return {
    text:
      "I'm not sure which flight you mean. Could you give me a flight number, or a destination and date?",
    blocks: [
      {
        type: "clarify",
        options: ["Will AA1234 be delayed?", "Show flights to Denver tomorrow"],
      },
    ],
  };
}

/** Follow-up the UI sends when the user picks a flight from a results card. */
export function promptForFlight(f: Flight) {
  return `Will ${f.flightNumber} be delayed?`;
}
