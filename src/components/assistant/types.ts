/**
 * UI-side message model for the UC5 conversational assistant.
 *
 * Cards are the assistant endpoint's own events (`AssistantEvent` in
 * `@/lib/contracts`), so the UI renders exactly what the server sent.
 */
import type { AssistantEvent } from "@/lib/contracts";

export type Role = "user" | "assistant";

/** One renderable piece of a message: prose, or a card from the tools the agent called. */
export type Block =
  | { type: "text"; text: string }
  | Extract<AssistantEvent, { type: "flights" | "prediction" | "clarify" | "fallback" }>;

export interface ChatMessage {
  id: string;
  role: Role;
  blocks: Block[];
  /** True while the assistant's text is still arriving. */
  streaming?: boolean;
  /** Assistant only: this reply as the server signed it, sent back as history. */
  turn?: { content: string; signature: string };
}

/** Where the chat is mounted — controls density and the fallback action. */
export type ChatVariant = "page" | "panel" | "popover";
