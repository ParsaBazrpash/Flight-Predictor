"use client";

/**
 * Chat state for the UC5 assistant. Talks to /api/assistant, which streams the
 * reply as newline-delimited AssistantEvent JSON.
 *
 * The conversation lives in component memory only, and the server keeps none, so
 * closing the tab discards it (NFR 4: persist nothing that could profile a user).
 * Each question therefore carries the visible conversation with it.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { ASSISTANT_LIMITS, AssistantEvent, type AssistantTurn } from "@/lib/contracts";
import type { Block, ChatMessage } from "./types";

const FALLBACK_ANNOUNCEMENT =
  "The assistant is unavailable right now. Use the flight search form instead.";

let counter = 0;
const nextId = () => `msg-${++counter}`;

const textOf = (blocks: Block[]) =>
  blocks.map((b) => (b.type === "text" ? b.text : "")).join("").trim();

/**
 * The last turns that fit the request limits, starting with a question. An
 * assistant reply goes back exactly as the server signed it, or not at all.
 */
function toTurns(messages: ChatMessage[]): AssistantTurn[] {
  const turns = messages
    .flatMap((m): AssistantTurn[] => {
      if (m.role === "assistant") return m.turn ? [{ role: "assistant", ...m.turn }] : [];
      const content = textOf(m.blocks).slice(0, ASSISTANT_LIMITS.turnChars);
      return content ? [{ role: "user", content }] : [];
    })
    .filter((t) => t.content.length <= ASSISTANT_LIMITS.turnChars)
    .slice(-ASSISTANT_LIMITS.turns);
  while (turns.length && turns[0].role !== "user") turns.shift();
  return turns;
}

/** Yields each event of an NDJSON response body as it arrives. */
async function* readEvents(body: ReadableStream<Uint8Array>) {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split("\n");
    buffer = lines.pop() ?? "";
    for (const line of lines) {
      if (!line.trim()) continue;
      const parsed = AssistantEvent.safeParse(JSON.parse(line));
      if (parsed.success) yield parsed.data;
    }
  }
}

export function useAssistantChat() {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  /** Set while waiting for the answer to start: what the assistant is doing. */
  const [status, setStatus] = useState<string | null>(null);
  const [streaming, setStreaming] = useState(false);
  /** Last finished assistant reply, for the screen-reader live region. */
  const [announcement, setAnnouncement] = useState("");
  const messagesRef = useRef(messages);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

  useEffect(() => () => abortRef.current?.abort(), []);

  const busy = status !== null || streaming;

  const send = useCallback(
    async (raw: string) => {
      const text = raw.trim().slice(0, ASSISTANT_LIMITS.questionChars);
      if (!text || abortRef.current) return;

      const user: ChatMessage = { id: nextId(), role: "user", blocks: [{ type: "text", text }] };
      const turns = toTurns([...messagesRef.current, user]);
      setMessages((m) => [...m, user]);
      setStatus("Looking that up…");
      setAnnouncement("");

      const controller = new AbortController();
      abortRef.current = controller;
      const id = nextId();
      let started = false;
      let reply = "";
      const cards: Block[] = [];
      let turn: ChatMessage["turn"];

      /** Creates the reply bubble on the first thing worth showing. */
      const ensureStarted = () => {
        if (started) return;
        started = true;
        setStatus(null);
        setStreaming(true);
        setMessages((m) => [...m, { id, role: "assistant", streaming: true, blocks: [] }]);
      };
      const showText = () =>
        setMessages((m) =>
          m.map((msg) =>
            msg.id === id ? { ...msg, blocks: [{ type: "text", text: reply }] } : msg,
          ),
        );

      try {
        const res = await fetch("/api/assistant", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ messages: turns }),
          signal: controller.signal,
        });

        if (!res.ok || !res.body) {
          // 400 and 429 carry a user-safe message (NFR 4); anything else is an outage.
          const message =
            res.status === 400 || res.status === 429
              ? ((await res.json().catch(() => null))?.error?.message as string | undefined)
              : undefined;
          ensureStarted();
          if (message) reply = message;
          else cards.push({ type: "fallback" });
        } else {
          for await (const event of readEvents(res.body)) {
            if (event.type === "status") {
              if (!started) setStatus(event.text);
            } else if (event.type === "text") {
              ensureStarted();
              reply += event.text;
              showText();
            } else if (event.type === "done") {
              turn = event.turn;
            } else {
              cards.push(event);
            }
          }
        }
      } catch {
        if (controller.signal.aborted) return;
        cards.push({ type: "fallback" });
      } finally {
        if (abortRef.current === controller) abortRef.current = null;
      }

      // Cards appear once the text is complete, like tool results arriving.
      ensureStarted();
      const blocks: Block[] = [...(reply ? [{ type: "text" as const, text: reply }] : []), ...cards];
      setMessages((m) =>
        m.map((msg) => (msg.id === id ? { ...msg, streaming: false, blocks, turn } : msg)),
      );
      setStreaming(false);
      setAnnouncement(cards.some((b) => b.type === "fallback") ? FALLBACK_ANNOUNCEMENT : reply);
    },
    [],
  );

  /** Stop generating: keep what has arrived, drop cards still to come. */
  const stop = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    setStatus(null);
    setStreaming(false);
    setMessages((m) =>
      m
        .map((msg) => (msg.streaming ? { ...msg, streaming: false } : msg))
        .filter((msg) => msg.role === "user" || msg.blocks.length > 0),
    );
  }, []);

  const reset = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    setMessages([]);
    setStatus(null);
    setStreaming(false);
    setAnnouncement("");
  }, []);

  return { messages, status, streaming, busy, announcement, send, stop, reset };
}
