/**
 * UC5 — Query Predictions via Conversational Assistant.
 *
 * Streams the reply as newline-delimited AssistantEvent JSON. The model answers
 * from the search and predict tools only, and their results reach the user as
 * cards built from the same payloads the rest of the app shows.
 *
 * Guardrails, in the order a question meets them:
 *   1. Rate limits per client, and a daily cap on the whole feature.
 *   2. Validation: length and shape (contracts.ts).
 *   3. History: invisible characters stripped; assistant turns the server did not
 *      sign are dropped (assistant/history.ts).
 *   4. A screening call with no tools turns away off-topic questions and prompt
 *      injection with fixed text (assistant/guard.ts).
 *   5. The answering model's rules, restated after the question (assistant/prompt.ts).
 *   6. Tools that only read, validate their arguments, and return data the app
 *      produced (assistant/tools.ts).
 *
 * Exceptions (Requirements Doc, UC5): when the model is unavailable, the reply is
 * the fallback event, which points the user to the search form.
 */
import { AssistantRequest, type AssistantEvent } from "@/lib/contracts";
import { GUARD_REPLIES } from "@/lib/assistant/guard";
import { signedTurn, trustedTurns } from "@/lib/assistant/history";
import { assistantSystemPrompt } from "@/lib/assistant/prompt";
import { assistantTools, ReplyCards, TOOL_STATUS } from "@/lib/assistant/tools";
import { fail, parseBody, rateLimited } from "@/lib/http";
import { POLICIES } from "@/lib/rate-limit";
import { assistant, assistantGuard } from "@/lib/services";

export const runtime = "nodejs";
/** Seconds. A few tool rounds, each bounded by its own timeouts (NFR 3). */
export const maxDuration = 60;

export async function POST(request: Request) {
  const limited = rateLimited(request, POLICIES.assistant);
  if (limited) return limited;

  const parsed = await parseBody(request, AssistantRequest);
  if (!parsed.ok) return parsed.response;

  const turns = trustedTurns(parsed.data.messages);
  if (turns.at(-1)?.role !== "user") {
    return fail("VALIDATION_ERROR", "Ask a question about a flight.", 400);
  }

  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    async start(controller) {
      const emit = (event: AssistantEvent) => {
        if (request.signal.aborted) return;
        controller.enqueue(encoder.encode(JSON.stringify(event) + "\n"));
      };
      let text = "";
      let cards: ReturnType<ReplyCards["toEvents"]> = [];

      try {
        if (!assistant || !assistantGuard) {
          emit({ type: "fallback" });
        } else {
          const verdict = await assistantGuard.check(turns, request.signal);
          if (verdict !== "flights") {
            // Fixed text: a refused question never reaches the model with the tools.
            const reply = GUARD_REPLIES[verdict];
            text = reply.text;
            cards = [{ type: "clarify", options: reply.options }];
            emit({ type: "text", text });
          } else {
            const collected = new ReplyCards();
            await assistant.reply({
              system: assistantSystemPrompt(),
              turns,
              tools: assistantTools(collected),
              onText: (delta) => {
                text += delta;
                emit({ type: "text", text: delta });
              },
              onToolCall: (name) => emit({ type: "status", text: TOOL_STATUS[name] ?? "Working…" }),
              signal: request.signal,
            });
            cards = collected.toEvents();
          }
          cards.forEach(emit);
        }
        emit({ type: "done", turn: signedTurn(text, cards) });
      } catch (cause) {
        // NFR 4: the cause stays in the server log.
        if (!request.signal.aborted) console.error("[assistant]", cause);
        emit({ type: "fallback" });
        emit({ type: "done" });
      }

      try {
        controller.close();
      } catch {
        // The user stopped the reply and the stream is already gone.
      }
    },
  });

  return new Response(body, {
    headers: {
      "Content-Type": "application/x-ndjson; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}
