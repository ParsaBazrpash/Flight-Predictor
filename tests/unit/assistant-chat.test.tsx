// @vitest-environment jsdom
import "../dom";
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useAssistantChat } from "@/components/assistant/use-assistant-chat";

afterEach(() => {
  vi.unstubAllGlobals();
});

function streamResponse(chunks: string[], status = 200) {
  const stream = new ReadableStream({
    pull(controller) {
      const next = chunks.shift();
      if (next === undefined) {
        controller.close();
        return;
      }
      controller.enqueue(new TextEncoder().encode(next));
    },
  });
  return new Response(stream, { status });
}

describe("useAssistantChat", () => {
  it("assembles a reply split across chunks and sends the signed turn back", async () => {
    const bodies: unknown[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
        bodies.push(JSON.parse(String(init?.body)));
        if (bodies.length === 1) {
          return streamResponse([
            '{"type":"status","text":"Searching flights…"}\n{"type":"text","text":"Hel',
            'lo"}\n{"type":"flights","flights":[]}\n{"type":"done","turn":{"content":"Hello","signature":"sig"}}\n',
          ]);
        }
        return streamResponse(['{"type":"text","text":"Again"}\n{"type":"done"}\n']);
      }),
    );

    const { result } = renderHook(() => useAssistantChat());
    await act(async () => {
      await result.current.send("  Will AA1234 be delayed?  ");
    });
    await waitFor(() => expect(result.current.messages).toHaveLength(2));
    expect(result.current.messages[1]).toMatchObject({
      role: "assistant",
      streaming: false,
      turn: { content: "Hello", signature: "sig" },
    });
    expect(result.current.messages[1]?.blocks.map((block) => block.type)).toEqual(["text", "flights"]);
    expect(result.current.announcement).toBe("Hello");

    await act(async () => {
      await result.current.send("What about Friday?");
    });
    const second = bodies[1] as { messages: { role: string; signature?: string }[] };
    expect(second.messages.map((message) => message.role)).toEqual(["user", "assistant", "user"]);
    expect(second.messages[1]?.signature).toBe("sig");
  });

  it("shows a rate-limit message from the server", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(
          JSON.stringify({ error: { message: "Too many requests. Please wait 9 seconds and try again." } }),
          { status: 429, headers: { "Content-Type": "application/json" } },
        ),
      ),
    );
    const { result } = renderHook(() => useAssistantChat());
    await act(async () => {
      await result.current.send("Hello");
    });
    expect(result.current.messages[1]?.blocks).toEqual([
      { type: "text", text: "Too many requests. Please wait 9 seconds and try again." },
    ]);
  });

  it("falls back when the request fails, and ignores a blank question", async () => {
    const fetchMock = vi.fn(async () => Promise.reject(new Error("offline")));
    vi.stubGlobal("fetch", fetchMock);
    const { result } = renderHook(() => useAssistantChat());
    await act(async () => {
      await result.current.send("   ");
    });
    expect(fetchMock).not.toHaveBeenCalled();

    await act(async () => {
      await result.current.send("Hello");
    });
    expect(result.current.messages.at(-1)?.blocks).toContainEqual({ type: "fallback" });
    expect(result.current.announcement).toMatch(/flight search form/);

    act(() => result.current.reset());
    expect(result.current.messages).toEqual([]);
  });

  it("stops an in-flight question without adding a fallback", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        (_input: RequestInfo | URL, init?: RequestInit) =>
          new Promise((_resolve, reject) => {
            init?.signal?.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")));
          }),
      ),
    );
    const { result } = renderHook(() => useAssistantChat());
    let pending: Promise<void> = Promise.resolve();
    act(() => {
      pending = result.current.send("Hello");
    });
    await waitFor(() => expect(result.current.busy).toBe(true));
    act(() => result.current.stop());
    await act(async () => {
      await pending;
    });
    expect(result.current.messages.some((message) => message.blocks.some((block) => block.type === "fallback"))).toBe(
      false,
    );
    expect(result.current.busy).toBe(false);
  });
});
