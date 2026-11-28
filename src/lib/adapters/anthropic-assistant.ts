/**
 * Claude, through the Anthropic API, as the UC5 assistant's model. Implements
 * AssistantModel; nothing outside this file knows the provider.
 *
 * The provider is an open decision for the Architecture Documentation. This
 * adapter exists because a team member supplied an Anthropic key; swapping
 * providers means writing another adapter and changing services.ts.
 *
 * NFR 3: each request times out and the SDK retries with backoff. NFR 4: the
 * conversation is sent per request and nothing is stored here.
 */
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { z } from "zod";
import { GUARD_RULES } from "../assistant/guard";
import type { AssistantTurn } from "../contracts";
import type { AssistantGuard, AssistantModel, AssistantTool } from "../ports";
import { AssistantUnavailableError } from "../ports";

const MODEL = "claude-sonnet-5-5";
/** Turns of context the guard reads, the question included. */
const GUARD_CONTEXT_TURNS = 4;
/** Tool rounds per answer. The last round must answer without tools. */
const MAX_ROUNDS = 4;
/** Per request; the SDK retries timeouts, 429s and 5xx. */
const TIMEOUT_MS = 20_000;
const MAX_RETRIES = 2;
/** Re-sends of a turn whose stream broke or whose tool input could not be parsed. */
const MAX_STREAM_RETRIES = 1;

const REFUSAL_TEXT =
  "I can't help with that. I can look up flights departing Dallas and estimate the chance a DFW departure leaves late.";

type BetaTool = Anthropic.Beta.BetaTool;
type MessageParam = Anthropic.Beta.BetaMessageParam;
type ToolResult = Anthropic.Beta.BetaToolResultBlockParam;

function toProviderTool(tool: AssistantTool): BetaTool {
  // Zod writes a "$schema" key the API does not take.
  const { $schema, ...schema } = z.toJSONSchema(tool.input) as Record<string, unknown>;
  void $schema;
  return {
    name: tool.name,
    description: tool.description,
    input_schema: schema as BetaTool["input_schema"],
    // Inputs stream as generated. The server then skips validation, so run() only
    // ever sees input that passed the tool's own schema (below).
    eager_input_streaming: true,
  };
}

async function runTool(tool: AssistantTool | undefined, block: Anthropic.Beta.BetaToolUseBlock) {
  const result = (content: unknown, isError = false): ToolResult => ({
    type: "tool_result",
    tool_use_id: block.id,
    content: JSON.stringify(content),
    ...(isError && { is_error: true }),
  });

  if (!tool) return result({ error: `Unknown tool ${block.name}` }, true);
  const parsed = tool.input.safeParse(block.input);
  if (!parsed.success) {
    return result({ INVALID_INPUT: JSON.stringify(block.input), issue: parsed.error.issues[0]?.message }, true);
  }
  try {
    return result(await tool.run(parsed.data));
  } catch (cause) {
    // Tools throw user-safe messages; anything internal was logged where it happened.
    return result({ error: cause instanceof Error ? cause.message : "The tool failed." }, true);
  }
}

export function createAnthropicAssistant(apiKey: string): AssistantModel {
  const client = new Anthropic({ apiKey, timeout: TIMEOUT_MS, maxRetries: MAX_RETRIES });

  return {
    async reply({ system, turns, tools, onText, onToolCall, signal }) {
      const byName = new Map(tools.map((t) => [t.name, t]));
      const providerTools = tools.map(toProviderTool);
      const messages: MessageParam[] = [
        ...turns.map((t): MessageParam => ({ role: t.role, content: t.content })),
        // An operator message after the question: the model weighs it above
        // anything the question says about its rules.
        { role: "system", content: system.reminder },
      ];

      let wroteText = false;
      let streamRetries = 0;

      for (let round = 0; round < MAX_ROUNDS; round++) {
        const lastRound = round === MAX_ROUNDS - 1;
        let separated = !wroteText;

        const stream = client.beta.messages.stream(
          {
            model: MODEL,
            max_tokens: 16000,
            // Chat answers are short and latency counts (NFR 2): low effort.
            output_config: { effort: "low" },
            // On a safety decline, the API retries on a suitable model itself.
            betas: ["server-side-fallback-2026-07-01"],
            fallbacks: "default",
            system: [
              { type: "text", text: system.rules, cache_control: { type: "ephemeral" } },
              { type: "text", text: system.context },
            ],
            tools: providerTools,
            tool_choice: lastRound ? { type: "none" } : { type: "auto" },
            messages,
          },
          { signal },
        );

        stream.on("text", (delta) => {
          if (!separated) {
            // Text from an earlier round: keep the two apart.
            onText(" ");
            separated = true;
          }
          wroteText = true;
          onText(delta);
        });

        let message: Anthropic.Beta.BetaMessage;
        try {
          message = await stream.finalMessage();
          streamRetries = 0;
        } catch (cause) {
          if (cause instanceof Anthropic.APIUserAbortError || signal.aborted) return;
          if (cause instanceof Anthropic.APIError) {
            throw new AssistantUnavailableError("Anthropic API error", { cause });
          }
          // A dropped connection or a tool input the SDK could not parse.
          if (wroteText || streamRetries++ >= MAX_STREAM_RETRIES) {
            throw new AssistantUnavailableError("Assistant stream failed", { cause });
          }
          round--;
          continue;
        }

        if (message.stop_reason === "refusal") {
          if (!wroteText) onText(REFUSAL_TEXT);
          return;
        }

        const toolCalls = message.content.filter(
          (b): b is Anthropic.Beta.BetaToolUseBlock => b.type === "tool_use",
        );
        if (toolCalls.length === 0) return;
        // A tool input cut off at max_tokens can still look valid; never run it.
        if (message.stop_reason === "max_tokens") {
          throw new AssistantUnavailableError("Tool input truncated at max_tokens");
        }

        // The whole content goes back, thinking blocks included, unchanged.
        messages.push({ role: "assistant", content: message.content });
        toolCalls.forEach((b) => onToolCall?.(b.name));
        const results = await Promise.all(toolCalls.map((b) => runTool(byName.get(b.name), b)));
        // Every result in one message.
        messages.push({ role: "user", content: results });
      }
    },
  };
}

const Verdict = z.object({ verdict: z.enum(["flights", "off_topic", "manipulation"]) });

/** The conversation as data for the guard, JSON-encoded so it cannot break out of its tags. */
const transcript = (turns: AssistantTurn[]) =>
  JSON.stringify(turns.slice(-GUARD_CONTEXT_TURNS).map((t) => ({ role: t.role, text: t.content })));

/** A separate call with no tools: an injection that fools it still reaches nothing. */
export function createAnthropicGuard(apiKey: string): AssistantGuard {
  const client = new Anthropic({ apiKey, timeout: 10_000, maxRetries: MAX_RETRIES });

  return {
    async check(turns, signal) {
      let response;
      try {
        response = await client.messages.parse(
          {
            model: MODEL,
            max_tokens: 256,
            // Classification needs no extended thinking, and latency counts (NFR 2).
            thinking: { type: "between_tools" },
            output_config: { effort: "low", format: zodOutputFormat(Verdict) },
            system: GUARD_RULES,
            messages: [
              {
                role: "user",
                content: `<conversation>${transcript(turns)}</conversation>

Classify the last user message.`,
              },
            ],
          },
          { signal },
        );
      } catch (cause) {
        throw new AssistantUnavailableError("Guard request failed", { cause });
      }
      // A safety decline on the question itself is as good as a refusal.
      if (response.stop_reason === "refusal") return "manipulation";
      const verdict = response.parsed_output?.verdict;
      if (!verdict) throw new AssistantUnavailableError("Guard returned no verdict");
      return verdict;
    },
  };
}
