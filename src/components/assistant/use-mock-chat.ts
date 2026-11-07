"use client";

/**
 * Chat state for the UI prototypes. Conversation lives in component memory
 * only — closing the tab discards it (NFR 4: persist nothing that could
 * profile a user).
 *
 * Simulates the real agent's timing: a short "thinking" pause (tool calls),
 * then text streamed word by word (NFR 2 — first token < 10s), then the tool
 * result cards.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { respond } from "./mock-assistant";
import type { ChatMessage } from "./types";

const THINK_MS = 900;
const WORD_MS = 28;

let counter = 0;
const nextId = () => `msg-${++counter}`;

export function useMockChat() {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [thinking, setThinking] = useState(false);
  const [streaming, setStreaming] = useState(false);
  /** Last finished assistant reply, for the screen-reader live region. */
  const [announcement, setAnnouncement] = useState("");
  const timers = useRef<number[]>([]);
  const activeId = useRef<string | null>(null);
  const pendingBlocks = useRef<ChatMessage["blocks"]>([]);

  const clearTimers = () => {
    timers.current.forEach((t) => window.clearTimeout(t));
    timers.current = [];
  };

  useEffect(() => clearTimers, []);

  const finish = useCallback((id: string, fullText: string) => {
    const blocks = pendingBlocks.current;
    setMessages((m) =>
      m.map((msg) =>
        msg.id === id
          ? {
              ...msg,
              streaming: false,
              blocks: [...msg.blocks.filter((b) => b.type === "text"), ...blocks],
            }
          : msg,
      ),
    );
    setStreaming(false);
    activeId.current = null;
    setAnnouncement(
      blocks.some((b) => b.type === "fallback")
        ? "The assistant is unavailable right now. Use the flight search form instead."
        : fullText,
    );
  }, []);

  const send = useCallback(
    (raw: string) => {
      const text = raw.trim();
      if (!text || thinking || streaming) return;

      const user: ChatMessage = { id: nextId(), role: "user", blocks: [{ type: "text", text }] };
      setMessages((m) => [...m, user]);
      setThinking(true);
      setAnnouncement("");

      const reply = respond(text);
      pendingBlocks.current = reply.blocks;

      timers.current.push(
        window.setTimeout(() => {
          setThinking(false);
          const id = nextId();
          activeId.current = id;
          setStreaming(true);
          setMessages((m) => [
            ...m,
            {
              id,
              role: "assistant",
              streaming: true,
              blocks: reply.text ? [{ type: "text", text: "" }] : [],
            },
          ]);

          const words = reply.text.split(/(\s+)/);
          if (!reply.text) {
            finish(id, "");
            return;
          }
          words.forEach((_, i) => {
            timers.current.push(
              window.setTimeout(() => {
                const partial = words.slice(0, i + 1).join("");
                setMessages((m) =>
                  m.map((msg) =>
                    msg.id === id ? { ...msg, blocks: [{ type: "text", text: partial }] } : msg,
                  ),
                );
                if (i === words.length - 1) finish(id, reply.text);
              }, i * WORD_MS),
            );
          });
        }, THINK_MS),
      );
    },
    [thinking, streaming, finish],
  );

  /** Stop generating: keep what has arrived, drop pending tool cards. */
  const stop = useCallback(() => {
    clearTimers();
    setThinking(false);
    if (activeId.current) {
      const id = activeId.current;
      pendingBlocks.current = [];
      setMessages((m) => m.map((msg) => (msg.id === id ? { ...msg, streaming: false } : msg)));
      activeId.current = null;
    }
    setStreaming(false);
  }, []);

  const reset = useCallback(() => {
    clearTimers();
    activeId.current = null;
    setMessages([]);
    setThinking(false);
    setStreaming(false);
    setAnnouncement("");
  }, []);

  return { messages, thinking, streaming, busy: thinking || streaming, announcement, send, stop, reset };
}
