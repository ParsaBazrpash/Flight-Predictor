/**
 * UI-side message model for the UC5 conversational assistant.
 *
 * DRAFT — UI exploration only. This is NOT an API contract: no assistant
 * endpoint exists yet, and the wire schema belongs in `@/lib/contracts` once
 * the team agrees on it. Payload blocks reuse the existing contract types so
 * the cards render exactly what the search/predict endpoints would return.
 */
import type { Flight, PredictResponse } from "@/lib/contracts";

export type Role = "user" | "assistant";

/**
 * One renderable piece of an assistant reply. A reply is prose plus, at most,
 * structured results from the tools the agent called.
 */
export type Block =
  | { type: "text"; text: string }
  /** UC1 via the agent: search results the user can act on. */
  | { type: "flights"; flights: Flight[] }
  /** UC2 via the agent: prediction, or actual status if already departed. */
  | { type: "prediction"; flight: Flight; result: PredictResponse }
  /** UC5 exception: ambiguous query — offer concrete rephrasings. */
  | { type: "clarify"; options: string[] }
  /** UC5 exception: LLM unavailable / rate limited — point to standard search. */
  | { type: "fallback" };

export interface ChatMessage {
  id: string;
  role: Role;
  blocks: Block[];
  /** True while the assistant's text is still arriving. */
  streaming?: boolean;
}

/** Where the chat is mounted — controls density and the fallback action. */
export type ChatVariant = "page" | "panel" | "popover";
