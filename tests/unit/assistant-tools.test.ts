import { describe, expect, it } from "vitest";
import { ReplyCards, assistantTools } from "@/lib/assistant/tools";
import { mockFlights } from "@/lib/adapters/mock";
import { dfwDate } from "@/lib/schedule-counts";

describe("ReplyCards", () => {
  it("lists flights by departure and moves a predicted flight onto its own card", async () => {
    const flights = await mockFlights.search({ origin: "DFW" });
    const [first, second] = [...flights].sort((a, b) =>
      a.scheduledDeparture.localeCompare(b.scheduledDeparture),
    );
    const cards = new ReplyCards();
    cards.showFlights([second, first]);
    cards.showPrediction(first, { kind: "actual", flightId: first.id, status: first.status });
    cards.suggest(["What about Friday?"]);
    expect(cards.toEvents()).toEqual([
      { type: "flights", flights: [second] },
      { type: "prediction", flight: first, result: { kind: "actual", flightId: first.id, status: first.status } },
      { type: "clarify", options: ["What about Friday?"] },
    ]);
  });
});

describe("assistant tools", () => {
  it("searches Dallas flights and describes them without a probability", async () => {
    const listed = await mockFlights.search({ destination: "ORD" });
    const cards = new ReplyCards();
    const search = assistantTools(cards).find((tool) => tool.name === "search_flights")!;
    const result = (await search.run({
      destination: "ORD",
      date: dfwDate(listed[0].scheduledDeparture),
    })) as { count: number; flights: { id: string; delayPredictionAvailable: boolean }[] };
    expect(result.count).toBe(1);
    expect(result.flights[0]?.id).toBe(listed[0].id);
    expect(result.flights[0]?.delayPredictionAvailable).toBe(true);
    expect(JSON.stringify(result)).not.toMatch(/delayProbability|%/);
    expect(cards.toEvents()[0]).toMatchObject({ type: "flights" });
  });

  it("rejects a search outside Dallas with the service-area message", async () => {
    const search = assistantTools(new ReplyCards()).find((tool) => tool.name === "search_flights")!;
    await expect(search.run({ origin: "JFK", date: "2026-11-07" })).rejects.toThrow(/Dallas/);
  });

  it("reports an actual status for a departed flight and a percentage for a scheduled one", async () => {
    const cards = new ReplyCards();
    const predict = assistantTools(cards).find((tool) => tool.name === "predict_flight")!;
    const departed = await predict.run({ flightId: "f-3" });
    expect(departed).toMatchObject({ alreadyDeparted: true, actualStatus: "departed" });

    const scheduled = (await predict.run({ flightId: "f-1" })) as {
      chanceOfDeparting15MinLatePercent: number;
      riskLevel: string;
      reasonsAvailable: boolean;
    };
    expect(scheduled.chanceOfDeparting15MinLatePercent).toBe(66);
    expect(scheduled.riskLevel).toBe("High");
    expect(scheduled.reasonsAvailable).toBe(false);
    expect(cards.toEvents().map((event) => event.type)).toEqual(["prediction", "prediction"]);
  });

  it("surfaces a missing flight as a tool error", async () => {
    const predict = assistantTools(new ReplyCards()).find((tool) => tool.name === "predict_flight")!;
    await expect(predict.run({ flightId: "missing" })).rejects.toThrow(/could not be found/);
  });

  it("shows up to three suggested replies", async () => {
    const cards = new ReplyCards();
    const suggest = assistantTools(cards).find((tool) => tool.name === "suggest_replies")!;
    await expect(suggest.run({ options: [] })).rejects.toThrow();
    await suggest.run({ options: ["Flights to Denver tomorrow"] });
    expect(cards.toEvents()).toEqual([{ type: "clarify", options: ["Flights to Denver tomorrow"] }]);
  });
});
