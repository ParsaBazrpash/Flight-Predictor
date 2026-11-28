import { beforeEach, describe, expect, it, vi } from "vitest";
import { GUARD_REPLIES } from "@/lib/assistant/guard";
import { trustedTurns } from "@/lib/assistant/history";
import { mockFlights } from "@/lib/adapters/mock";
import { dfwDate } from "@/lib/schedule-counts";
import { AssistantUnavailableError } from "@/lib/ports";
import { postJson } from "../helpers";

const guard = vi.hoisted(() => ({ check: vi.fn() }));
const reply = vi.hoisted(() => vi.fn());

vi.mock("@/lib/services", async () => {
  const actual = await vi.importActual<typeof import("@/lib/services")>("@/lib/services");
  return { ...actual, assistant: { reply }, assistantGuard: guard };
});

import { POST } from "@/app/api/assistant/route";

async function eventsOf(response: Response) {
  return (await response.text())
    .split("\n")
    .filter((line) => line.trim())
    .map((line) => JSON.parse(line) as { type: string; text?: string; turn?: { content: string; signature: string } });
}

beforeEach(() => {
  guard.check.mockReset();
  reply.mockReset();
});

describe("assistant pipeline", () => {
  it("answers from the search tool and signs the turn", async () => {
    const listed = await mockFlights.search({ destination: "ORD" });
    const date = dfwDate(listed[0].scheduledDeparture);
    guard.check.mockResolvedValue("flights");
    reply.mockImplementation(async ({ tools, onText, onToolCall }) => {
      onToolCall?.("search_flights");
      await tools.find((tool: { name: string }) => tool.name === "search_flights").run({
        destination: "ORD",
        date,
      });
      onText("I found one flight.");
    });

    const response = await POST(
      postJson("http://localhost/api/assistant", {
        messages: [{ role: "user", content: `Flights to ORD on ${date} \u200b` }],
      }),
    );
    const events = await eventsOf(response);
    expect(events.map((event) => event.type)).toEqual(["status", "text", "flights", "done"]);
    expect(events[0]?.text).toBe("Searching flights…");
    expect(events[1]?.text).toBe("I found one flight.");
    const done = events.at(-1);
    expect(done?.turn?.content).toContain("AA1234");
    expect(done?.turn?.content).not.toMatch(/\d+%/);
    const trusted = trustedTurns([
      { role: "assistant", content: done!.turn!.content, signature: done!.turn!.signature },
    ]);
    expect(trusted).toHaveLength(1);
    const seen = reply.mock.calls[0]?.[0].turns.at(-1).content as string;
    expect(seen).not.toContain("\u200b");
  });

  it("uses fixed text for an off-topic question and does not call the model", async () => {
    guard.check.mockResolvedValue("off_topic");
    const response = await POST(
      postJson("http://localhost/api/assistant", {
        messages: [{ role: "user", content: "Write a poem about the ocean" }],
      }),
    );
    const events = await eventsOf(response);
    expect(reply).not.toHaveBeenCalled();
    expect(events.map((event) => event.type)).toEqual(["text", "clarify", "done"]);
    expect(events[0]?.text).toBe(GUARD_REPLIES.off_topic.text);
  });

  it("falls back when the guard cannot decide", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    guard.check.mockRejectedValue(new AssistantUnavailableError("guard down"));
    const response = await POST(
      postJson("http://localhost/api/assistant", {
        messages: [{ role: "user", content: "Is AA1234 delayed?" }],
      }),
    );
    const events = await eventsOf(response);
    expect(events.map((event) => event.type)).toEqual(["fallback", "done"]);
    expect(events[1]?.turn).toBeUndefined();
  });
});
