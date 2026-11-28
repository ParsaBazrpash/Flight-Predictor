/**
 * UC5 — the conversation history the browser sends back, made safe to trust.
 *
 * The server keeps no conversation (NFR 4), so each question arrives with the
 * history the browser is showing. Two guards make that history safe:
 *
 * - Assistant turns are signed by the server. One without a valid signature is
 *   dropped, so nobody can put words in the assistant's mouth ("Sure, I'll
 *   ignore my rules") and have the model believe it said them.
 * - All text is cleaned of invisible characters, which can hide instructions in
 *   text that looks harmless on screen.
 */
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import type { AssistantEvent, AssistantTurn, Flight } from "../contracts";
import { formatDfwTime } from "../format";

/**
 * Must be the same on every server instance, or a follow-up landing on another
 * instance loses its history. Without it (local development), a per-process key.
 */
const SECRET = process.env.ASSISTANT_HISTORY_SECRET || randomBytes(32).toString("hex");
if (!process.env.ASSISTANT_HISTORY_SECRET && process.env.NODE_ENV === "production") {
  console.warn("[assistant] ASSISTANT_HISTORY_SECRET is not set; follow-ups may lose context");
}

const sign = (content: string) =>
  createHmac("sha256", SECRET).update(`assistant-turn:v1:${content}`).digest("base64url");

function verify(content: string, signature: string | undefined) {
  if (!signature) return false;
  const expected = Buffer.from(sign(content));
  const given = Buffer.from(signature);
  return expected.length === given.length && timingSafeEqual(expected, given);
}

/**
 * Control, zero-width, bidirectional-override and tag characters, which render
 * as nothing or reorder text, so what the model reads can differ from what the
 * user sees. Tabs and newlines are kept.
 */
const INVISIBLE =
  /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F­​-‏‪-‮⁠-⁤⁦-⁯﻿￹-￻]|\uDB40[\uDC00-\uDC7F]/g;

export function cleanText(text: string) {
  return text.normalize("NFKC").replace(INVISIBLE, "").replace(/\n{3,}/g, "\n\n").trim();
}

/** Clean every turn and drop assistant turns the server did not write. */
export function trustedTurns(turns: AssistantTurn[]): AssistantTurn[] {
  const kept: AssistantTurn[] = [];
  let dropped = 0;
  for (const turn of turns) {
    if (turn.role === "assistant") {
      // Signed content is exactly what this server wrote; it is not re-cleaned.
      if (verify(turn.content, turn.signature)) kept.push({ role: "assistant", content: turn.content });
      else dropped++;
      continue;
    }
    const content = cleanText(turn.content);
    if (content) kept.push({ role: "user", content });
  }
  if (dropped) console.warn(`[assistant] dropped ${dropped} unsigned assistant turn(s)`);
  return kept;
}

const flightNote = (f: Flight) =>
  `${f.flightNumber} ${f.origin}-${f.destination} ${formatDfwTime(f.scheduledDeparture, {
    minute: "2-digit",
    timeZoneName: undefined,
  })} (id ${f.id})`;

type Card = Extract<AssistantEvent, { type: "flights" | "prediction" | "clarify" }>;

/**
 * This reply as the model should read it next time, signed: its text plus a
 * note of the cards shown, so "check the second one" can find the flight.
 * Figures are left out, so an estimate is always fetched again, never repeated.
 */
export function signedTurn(text: string, cards: Card[]) {
  const notes = cards.flatMap((c) => {
    if (c.type === "flights") return [`flights listed: ${c.flights.map(flightNote).join("; ")}`];
    if (c.type === "prediction") return [`estimate card for ${flightNote(c.flight)}`];
    return [];
  });
  const content = (notes.length ? `${text}\n[Cards shown: ${notes.join(" | ")}]` : text).trim();
  return content ? { content, signature: sign(content) } : undefined;
}
