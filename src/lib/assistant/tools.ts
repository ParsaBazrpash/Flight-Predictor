/**
 * UC5 — the tools the assistant's model may call, and the cards they produce.
 *
 * The model only ever sees what these tools return, and the user only ever sees
 * cards built from the same search and predict results the rest of the app shows.
 * Neither side can display a figure the services did not produce (UC5).
 */
import { z } from "zod";
import {
  AirportCode,
  FlightNumber,
  FlightSearchRequest,
  IsoDate,
  type AssistantEvent,
  type Flight,
  type PredictResponse,
} from "../contracts";
import { formatDfwTime } from "../format";
import { predictFlight } from "../predict-flight";
import { UnsupportedSearchError, type AssistantTool } from "../ports";
import { riskBand } from "../risk";
import { flights } from "../services";
import { SERVICE_AREA } from "../service-area";

/** The model's only origin. Kept in step with the Flask service. */
const PREDICTABLE_ORIGIN = "DFW";
/** More than this is too many to read in a chat card. */
const CARD_LIMIT = 10;

type Card = Extract<AssistantEvent, { type: "flights" | "prediction" | "clarify" }>;

/**
 * Collects the cards one reply produces. Flights from every search in the reply
 * go in one list (O'Hare and Midway, say), less any that got a prediction card.
 */
export class ReplyCards {
  private flightList = new Map<string, Flight>();
  private predictions = new Map<string, { flight: Flight; result: PredictResponse }>();
  private clarify: string[] | null = null;

  showFlights(list: Flight[]) {
    for (const f of list) this.flightList.set(f.id, f);
  }
  showPrediction(flight: Flight, result: PredictResponse) {
    this.predictions.set(flight.id, { flight, result });
  }
  suggest(options: string[]) {
    this.clarify = options;
  }

  toEvents(): Card[] {
    const events: Card[] = [];
    const listed = [...this.flightList.values()]
      .filter((f) => !this.predictions.has(f.id))
      .sort((a, b) => a.scheduledDeparture.localeCompare(b.scheduledDeparture));
    if (listed.length) events.push({ type: "flights", flights: listed });
    // Predictions run in parallel and finish in any order; show them by departure.
    const predicted = [...this.predictions.values()].sort((a, b) =>
      a.flight.scheduledDeparture.localeCompare(b.flight.scheduledDeparture),
    );
    for (const p of predicted) events.push({ type: "prediction", ...p });
    if (this.clarify?.length) events.push({ type: "clarify", options: this.clarify });
    return events;
  }
}

const SearchInput = z.object({
  flightNumber: FlightNumber.optional().describe(
    "Airline code and number with no space, e.g. AA1234.",
  ),
  origin: z
    .enum(SERVICE_AREA.origins)
    .optional()
    .describe("Departure airport. Leave out to search every Dallas airport."),
  destination: AirportCode.optional().describe("IATA code of the arrival airport, e.g. ORD."),
  // Required: without a date the provider returns the nearest flight, which may not
  // be the day the user means.
  date: IsoDate.describe(
    "Local departure date at Dallas, YYYY-MM-DD. Use today's date if the user gave none.",
  ),
});

const PredictInput = z.object({
  flightId: z.string().min(1).max(200).describe("The `id` of a flight from search_flights."),
});

const SuggestInput = z.object({
  options: z
    .array(z.string().trim().min(1).max(80))
    .min(1)
    .max(3)
    .describe("Short questions the user could send next, in their voice."),
});

/** A flight as the model reads it: times in Dallas time, plus what it can do next. */
function describeFlight(f: Flight) {
  return {
    id: f.id,
    flightNumber: f.flightNumber,
    airline: f.airline,
    origin: f.origin,
    destination: f.destination,
    departsDallasTime: formatDfwTime(f.scheduledDeparture, { minute: "2-digit" }),
    status: f.status,
    delayPredictionAvailable: f.origin === PREDICTABLE_ORIGIN && f.status === "scheduled",
  };
}

/** The status the UI shows while a tool runs. */
export const TOOL_STATUS: Record<string, string> = {
  search_flights: "Searching flights…",
  predict_flight: "Checking the delay model…",
};

export function assistantTools(cards: ReplyCards): AssistantTool[] {
  return [
    {
      name: "search_flights",
      description:
        "Find scheduled flights departing Dallas (DFW or DAL) to US airports. Give a flight " +
        "number, a destination, or both, and one date. To check several days, call it once " +
        "per day. Results are shown to the " +
        "user as a list, so do not repeat the list in your answer.",
      input: SearchInput,
      async run(input) {
        const criteria = FlightSearchRequest.safeParse(input);
        if (!criteria.success) {
          throw new Error("Give a flight number or a destination to search.");
        }
        try {
          const found = (await flights.search(criteria.data)).sort((a, b) =>
            a.scheduledDeparture.localeCompare(b.scheduledDeparture),
          );
          const shown = found.slice(0, CARD_LIMIT);
          if (shown.length) cards.showFlights(shown);
          return {
            count: found.length,
            shownToUser: shown.length,
            flights: shown.map(describeFlight),
          };
        } catch (cause) {
          if (cause instanceof UnsupportedSearchError) throw new Error(cause.message);
          console.error("[assistant.search]", cause);
          throw new Error("Flight search is temporarily unavailable.");
        }
      },
    },
    {
      name: "predict_flight",
      description:
        "Get the delay model's estimate for one flight: the chance it departs 15 or more " +
        "minutes late. Only for flights from DFW. Call it every time you report an " +
        "estimate, never reuse an earlier figure. The result is shown to the user as a card.",
      input: PredictInput,
      async run(input) {
        const { flightId } = PredictInput.parse(input);
        const outcome = await predictFlight(flightId);
        if (!outcome.ok) {
          if (outcome.context) console.error(`[assistant.${outcome.context}]`, outcome.cause);
          throw new Error(outcome.message);
        }

        const { flight, result } = outcome;
        cards.showPrediction(flight, result);
        if (result.kind === "actual") {
          return {
            flight: describeFlight(flight),
            alreadyDeparted: true,
            actualStatus: result.status,
            actualDelayMinutes: result.actualDelayMinutes ?? null,
          };
        }

        const p = result.prediction;
        return {
          flight: describeFlight(flight),
          chanceOfDeparting15MinLatePercent: Math.round(p.delayProbability * 100),
          riskLevel: riskBand(p.delayProbability).label,
          forecastWeatherIncluded: p.weatherReading !== undefined,
          servedFromCache: p.cached,
          // The model returns no reasons. Say so, so it is never tempted to supply some.
          reasonsAvailable: false,
        };
      },
    },
    {
      name: "suggest_replies",
      description:
        "Show the user up to three tappable follow-up questions. Use it when their request " +
        "is unclear, alongside one short clarifying question.",
      input: SuggestInput,
      async run(input) {
        cards.suggest(SuggestInput.parse(input).options);
        return { shown: true };
      },
    },
  ];
}
