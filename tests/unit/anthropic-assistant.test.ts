import { beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import type { AssistantTool } from "@/lib/ports";
import { AssistantUnavailableError } from "@/lib/ports";

const { streamMock, parseMock, constructed } = vi.hoisted(() => ({
  streamMock: vi.fn(),
  parseMock: vi.fn(),
  constructed: [] as unknown[],
}));

vi.mock("@anthropic-ai/sdk", () => {
  class APIError extends Error {}
  class APIUserAbortError extends Error {}
  class Anthropic {
    static APIError = APIError;
    static APIUserAbortError = APIUserAbortError;
    beta = { messages: { stream: streamMock } };
    messages = { parse: parseMock };
    constructor(options: unknown) {
      constructed.push(options);
    }
  }
  return { default: Anthropic };
});

vi.mock("@anthropic-ai/sdk/helpers/zod", () => ({
  zodOutputFormat: () => ({ type: "json_schema" }),
}));

import Anthropic from "@anthropic-ai/sdk";
import { createAnthropicAssistant, createAnthropicGuard } from "@/lib/adapters/anthropic-assistant";

const system = { rules: "rules", context: "today", reminder: "stay a flight assistant" };
const signal = new AbortController().signal;

function tool(run: AssistantTool["run"] = async () => ({ ok: true })): AssistantTool {
  return {
    name: "search_flights",
    description: "Find flights",
    input: z.object({ destination: z.string() }),
    run,
  };
}

function streamOf(finalMessage: () => Promise<unknown> | unknown, text?: string) {
  const handlers = new Map<string, (delta: string) => void>();
  return {
    on(event: string, callback: (delta: string) => void) {
      handlers.set(event, callback);
    },
    async finalMessage() {
      if (text) handlers.get("text")?.(text);
      return finalMessage();
    },
  };
}

beforeEach(() => {
  streamMock.mockReset();
  parseMock.mockReset();
  constructed.length = 0;
});

describe("Anthropic assistant", () => {
  it("streams text and places the reminder after the question", async () => {
    streamMock.mockImplementation((body: { tools: { input_schema: Record<string, unknown> }[] }) => {
      expect(body.tools[0]?.input_schema.$schema).toBeUndefined();
      return streamOf(async () => ({ stop_reason: "end_turn", content: [{ type: "text", text: "Hello" }] }), "Hello");
    });
    const onText = vi.fn();
    await createAnthropicAssistant("sk-test").reply({
      system,
      turns: [{ role: "user", content: "Any delays?" }],
      tools: [tool()],
      onText,
      signal,
    });
    expect(onText).toHaveBeenCalledWith("Hello");
    const sent = streamMock.mock.calls[0]?.[0] as { messages: { role: string; content: string }[] };
    expect(sent.messages.at(-1)).toEqual({ role: "system", content: system.reminder });
    expect(constructed[0]).toMatchObject({ apiKey: "sk-test", timeout: 20_000, maxRetries: 2 });
  });

  it("runs a tool and sends the result back before the next round", async () => {
    const run = vi.fn(async () => ({ count: 1 }));
    streamMock
      .mockImplementationOnce(() =>
        streamOf(async () => ({
          stop_reason: "tool_use",
          content: [{ type: "tool_use", id: "t1", name: "search_flights", input: { destination: "ORD" } }],
        })),
      )
      .mockImplementationOnce(() =>
        streamOf(async () => ({ stop_reason: "end_turn", content: [] }), "Done"),
      );
    const onToolCall = vi.fn();
    await createAnthropicAssistant("sk-test").reply({
      system,
      turns: [{ role: "user", content: "ORD tomorrow" }],
      tools: [tool(run)],
      onText: vi.fn(),
      onToolCall,
      signal,
    });
    expect(onToolCall).toHaveBeenCalledWith("search_flights");
    expect(run).toHaveBeenCalledWith({ destination: "ORD" });
    const second = streamMock.mock.calls[1]?.[0] as {
      messages: { content: { is_error?: boolean; content?: string }[] }[];
    };
    const results = second.messages.at(-1)?.content;
    expect(JSON.parse(results?.[0]?.content ?? "")).toEqual({ count: 1 });
  });

  it("reports an unknown or invalid tool call without running it", async () => {
    const run = vi.fn();
    streamMock
      .mockImplementationOnce(() =>
        streamOf(async () => ({
          stop_reason: "tool_use",
          content: [
            { type: "tool_use", id: "bad", name: "search_flights", input: {} },
            { type: "tool_use", id: "missing", name: "nope", input: {} },
          ],
        })),
      )
      .mockImplementationOnce(() => streamOf(async () => ({ stop_reason: "end_turn", content: [] })));
    await createAnthropicAssistant("sk-test").reply({
      system,
      turns: [{ role: "user", content: "Hi" }],
      tools: [tool(run)],
      onText: vi.fn(),
      signal,
    });
    expect(run).not.toHaveBeenCalled();
    const second = streamMock.mock.calls[1]?.[0] as {
      messages: { content: { is_error?: boolean; content: string }[] }[];
    };
    const results = second.messages.at(-1)?.content ?? [];
    expect(results.every((result) => result.is_error)).toBe(true);
    expect(results[1]?.content).toMatch(/Unknown tool/);
  });

  it("uses the fixed refusal when the model declines before writing", async () => {
    streamMock.mockImplementation(() => streamOf(async () => ({ stop_reason: "refusal", content: [] })));
    const onText = vi.fn();
    await createAnthropicAssistant("sk-test").reply({
      system,
      turns: [{ role: "user", content: "Hi" }],
      tools: [],
      onText,
      signal,
    });
    expect(onText.mock.calls[0]?.[0]).toMatch(/can't help with that/);
  });

  it("turns an API error into an unavailable assistant", async () => {
    streamMock.mockImplementation(() => ({
      on() {},
      async finalMessage() {
        throw new Anthropic.APIError(529, undefined, "overloaded", undefined);
      },
    }));
    await expect(
      createAnthropicAssistant("sk-test").reply({
        system,
        turns: [{ role: "user", content: "Hi" }],
        tools: [],
        onText: vi.fn(),
        signal,
      }),
    ).rejects.toBeInstanceOf(AssistantUnavailableError);
  });

  it("stops quietly when the user aborts", async () => {
    streamMock.mockImplementation(() => ({
      on() {},
      async finalMessage() {
        throw new Anthropic.APIUserAbortError({ message: "aborted" });
      },
    }));
    const onText = vi.fn();
    await createAnthropicAssistant("sk-test").reply({
      system,
      turns: [{ role: "user", content: "Hi" }],
      tools: [],
      onText,
      signal,
    });
    expect(onText).not.toHaveBeenCalled();
  });

  it("retries one broken stream, then gives up", async () => {
    streamMock.mockImplementation(() => ({
      on() {},
      async finalMessage() {
        throw new Error("socket hang up");
      },
    }));
    await expect(
      createAnthropicAssistant("sk-test").reply({
        system,
        turns: [{ role: "user", content: "Hi" }],
        tools: [],
        onText: vi.fn(),
        signal,
      }),
    ).rejects.toBeInstanceOf(AssistantUnavailableError);
    expect(streamMock).toHaveBeenCalledTimes(2);
  });

  it("refuses to run a tool call that was cut off", async () => {
    const run = vi.fn();
    streamMock.mockImplementation(() =>
      streamOf(async () => ({
        stop_reason: "max_tokens",
        content: [{ type: "tool_use", id: "t1", name: "search_flights", input: { destination: "ORD" } }],
      })),
    );
    await expect(
      createAnthropicAssistant("sk-test").reply({
        system,
        turns: [{ role: "user", content: "Hi" }],
        tools: [tool(run)],
        onText: vi.fn(),
        signal,
      }),
    ).rejects.toThrow(/max_tokens/);
    expect(run).not.toHaveBeenCalled();
  });
});

describe("Anthropic guard", () => {
  it("returns the verdict and only sends the last few turns", async () => {
    parseMock.mockResolvedValue({ stop_reason: "end_turn", parsed_output: { verdict: "off_topic" } });
    const turns = [1, 2, 3, 4, 5, 6].map((n) => ({
      role: "user" as const,
      content: `question ${n}`,
    }));
    const verdict = await createAnthropicGuard("sk-test").check(turns, signal);
    expect(verdict).toBe("off_topic");
    const content = (parseMock.mock.calls[0]?.[0] as { messages: { content: string }[] }).messages[0]?.content;
    expect(content).toContain("question 6");
    expect(content).not.toContain("question 1");
    expect(content).toContain("question 3");
  });

  it("treats a safety refusal as manipulation", async () => {
    parseMock.mockResolvedValue({ stop_reason: "refusal", parsed_output: null });
    await expect(createAnthropicGuard("sk-test").check([{ role: "user", content: "Hi" }], signal)).resolves.toBe(
      "manipulation",
    );
  });

  it("fails closed when the guard returns nothing or cannot be reached", async () => {
    parseMock.mockResolvedValueOnce({ stop_reason: "end_turn", parsed_output: null });
    await expect(
      createAnthropicGuard("sk-test").check([{ role: "user", content: "Hi" }], signal),
    ).rejects.toBeInstanceOf(AssistantUnavailableError);

    parseMock.mockRejectedValueOnce(new Error("timeout"));
    await expect(
      createAnthropicGuard("sk-test").check([{ role: "user", content: "Hi" }], signal),
    ).rejects.toBeInstanceOf(AssistantUnavailableError);
  });
});
