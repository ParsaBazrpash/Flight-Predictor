"use client";

/**
 * The UC5 conversational assistant — shared by all three layout prototypes.
 * Shells (full page, side panel, floating popover) only decide where this
 * sits; the conversation behaviour is identical everywhere.
 */
import { ArrowUp, Bot, Info, RotateCcw, Square, X } from "lucide-react";
import {
  useEffect,
  useId,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { ClarifyChips, FallbackCard, FlightsCard, PredictionCard } from "./chat-blocks";
import { ASSISTANT_LIMITS, type Flight, type PredictResponse } from "@/lib/contracts";
import type { ChatMessage, ChatVariant } from "./types";
import { useAssistantChat } from "./use-assistant-chat";

/** NFR 4 input validation — keep questions short and bounded. */
const MAX_LENGTH = ASSISTANT_LIMITS.questionChars;

/** Starter prompts — each one walks a different UC5 path. */
const SUGGESTIONS = [
  "Show flights from DFW to Denver tomorrow",
  "Will my flight to Chicago tomorrow morning be late?",
  "Can you predict cancellations?",
  "Why would a flight get a high delay risk?",
];

/** Opens an estimate's full details beside the chat. `auto` when the chat did it unasked. */
export type ShowPrediction = (
  flight: Flight,
  result: PredictResponse,
  options: { auto: boolean },
) => void;

export function AssistantChat({
  variant,
  onClose,
  onUseSearch,
  onShowPrediction,
  autoFocus = false,
  headerExtra,
}: {
  variant: ChatVariant;
  onClose?: () => void;
  onUseSearch?: () => void;
  onShowPrediction?: ShowPrediction;
  autoFocus?: boolean;
  headerExtra?: ReactNode;
}) {
  const chat = useAssistantChat();
  const [draft, setDraft] = useState("");
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const compact = variant !== "page";

  useEffect(() => {
    if (autoFocus) inputRef.current?.focus();
  }, [autoFocus]);

  // A reply about one specific flight opens its full details beside the chat. A
  // reply comparing several leaves the choice to the user ("Show details").
  const shownRef = useRef(new Set<string>());
  useEffect(() => {
    const last = chat.messages.at(-1);
    if (!onShowPrediction || last?.role !== "assistant" || last.streaming) return;
    if (shownRef.current.has(last.id)) return;
    shownRef.current.add(last.id);
    const predictions = last.blocks.filter((b) => b.type === "prediction");
    if (predictions.length === 1) {
      const [p] = predictions;
      onShowPrediction(p.flight, p.result, { auto: true });
    }
  }, [chat.messages, onShowPrediction]);

  // Keep the newest content in view while the reply streams in.
  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [chat.messages, chat.status]);

  function submit(event?: FormEvent) {
    event?.preventDefault();
    if (!draft.trim() || chat.busy) return;
    chat.send(draft);
    setDraft("");
    if (inputRef.current) inputRef.current.style.height = "";
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      submit();
    }
  }

  function pick(prompt: string) {
    chat.send(prompt);
    inputRef.current?.focus();
  }

  const empty = chat.messages.length === 0;

  return (
    <section aria-labelledby={titleId} className="flex h-full min-h-0 flex-col bg-surface">
      {/* Header */}
      <header
        className={`flex shrink-0 items-center justify-between gap-2 border-b border-border-hairline py-3 ${
          compact ? "px-4" : "px-[max(1rem,calc((100%-48rem)/2+1.5rem))]"
        }`}
      >
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-accent text-accent-ink">
            <Bot className="size-4" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <h2 id={titleId} className="truncate text-sm font-semibold leading-tight">
              Flight assistant
            </h2>
            <p className="truncate text-xs text-ink-muted">AI assistant · can make mistakes</p>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {headerExtra}
          {!empty && (
            <IconButton label="Start a new conversation" onClick={chat.reset}>
              <RotateCcw className="size-4" aria-hidden="true" />
            </IconButton>
          )}
          {onClose && (
            <IconButton label="Close assistant" onClick={onClose}>
              <X className="size-4" aria-hidden="true" />
            </IconButton>
          )}
        </div>
      </header>

      {/* Thread */}
      <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        <div
          className={`mx-auto flex w-full flex-col gap-5 ${
            compact ? "px-4 py-4" : "max-w-3xl px-4 py-6 sm:px-6 sm:py-8"
          }`}
        >
          {empty ? (
            <Welcome compact={compact} onPick={pick} />
          ) : (
            <div role="log" aria-label="Conversation" className="flex flex-col gap-5">
              {chat.messages.map((m) => (
                <Message
                  key={m.id}
                  message={m}
                  variant={variant}
                  onPick={pick}
                  busy={chat.busy}
                  onUseSearch={onUseSearch}
                  onShowPrediction={onShowPrediction}
                />
              ))}
              {chat.status && <Thinking status={chat.status} />}
            </div>
          )}
        </div>
      </div>

      {/* Screen readers hear the finished reply once, not every streamed word. */}
      <p aria-live="polite" className="sr-only">
        {chat.announcement}
      </p>

      {/* Composer */}
      <form
        onSubmit={submit}
        className={`shrink-0 border-t border-border-hairline ${compact ? "p-3" : "px-4 py-4 sm:px-6"}`}
      >
        <div className={compact ? "" : "mx-auto max-w-3xl"}>
          <div className="flex items-end gap-2 rounded-(--radius) border border-border-hairline bg-field p-1.5 focus-within:border-(--accent-badge)">
            <label htmlFor={`${titleId}-input`} className="sr-only">
              Ask about a flight
            </label>
            <textarea
              id={`${titleId}-input`}
              ref={inputRef}
              rows={1}
              value={draft}
              maxLength={MAX_LENGTH}
              onChange={(e) => {
                setDraft(e.target.value);
                e.target.style.height = "";
                e.target.style.height = `${Math.min(e.target.scrollHeight, 160)}px`;
              }}
              onKeyDown={onKeyDown}
              placeholder="Ask about a flight from DFW…"
              className="max-h-40 min-h-9 flex-1 resize-none bg-transparent px-2 py-2 text-sm text-ink-primary outline-none placeholder:text-ink-muted"
            />
            {chat.busy ? (
              <button
                type="button"
                onClick={chat.stop}
                aria-label="Stop generating"
                className="flex size-9 shrink-0 items-center justify-center rounded-(--radius-sm) border border-border-hairline bg-surface text-ink-primary transition-colors hover:bg-accent-soft"
              >
                <Square className="size-3.5 fill-current" aria-hidden="true" />
              </button>
            ) : (
              <button
                type="submit"
                disabled={!draft.trim()}
                aria-label="Send question"
                className="flex size-9 shrink-0 items-center justify-center rounded-(--radius-sm) bg-accent text-accent-ink transition-colors hover:brightness-110 disabled:opacity-40"
              >
                <ArrowUp className="size-4" aria-hidden="true" />
              </button>
            )}
          </div>
          {/* NFR 4: users must be told their questions go to an external LLM. */}
          <p className="mt-2 flex items-start gap-1.5 text-[11px] leading-snug text-ink-muted">
            <Info className="mt-px size-3 shrink-0" aria-hidden="true" />
            <span>
              Questions are sent to an external AI service. Don&apos;t include personal details.
              Nothing is saved after you leave.
            </span>
          </p>
        </div>
      </form>
    </section>
  );
}

function Welcome({ compact, onPick }: { compact: boolean; onPick: (p: string) => void }) {
  return (
    <div className={compact ? "" : "pt-4 sm:pt-10"}>
      <h3 className={`font-semibold tracking-tight ${compact ? "text-base" : "text-2xl"}`}>
        Ask about a flight
      </h3>
      <p className={`mt-1.5 text-ink-secondary ${compact ? "text-sm" : "text-base"}`}>
        I can find flights departing Dallas and estimate the chance a DFW departure leaves 15 or
        more minutes late.
      </p>

      <div className={`mt-5 grid gap-2 ${compact ? "" : "sm:grid-cols-2"}`}>
        {SUGGESTIONS.map((s) => (
          <button
            key={s}
            type="button"
            onClick={() => onPick(s)}
            className="rounded-(--radius-sm) border border-border-hairline bg-surface px-3.5 py-3 text-left text-sm text-ink-primary shadow-card transition-colors hover:bg-accent-soft"
          >
            {s}
          </button>
        ))}
      </div>


      <p className="mt-6 text-xs text-ink-muted">
        Not available: cancellation, diversion and delay-length predictions, or reasons for an
        individual estimate.
      </p>
    </div>
  );
}

function Message({
  message,
  variant,
  onPick,
  busy,
  onUseSearch,
  onShowPrediction,
}: {
  message: ChatMessage;
  variant: ChatVariant;
  onPick: (p: string) => void;
  busy: boolean;
  onUseSearch?: () => void;
  onShowPrediction?: ShowPrediction;
}) {
  if (message.role === "user") {
    const text = message.blocks.find((b) => b.type === "text");
    return (
      <div className="flex justify-end">
        <p className="sr-only">You said:</p>
        <p className="max-w-[85%] rounded-(--radius) rounded-br-sm bg-accent px-3.5 py-2.5 text-sm whitespace-pre-wrap text-accent-ink">
          {text?.type === "text" ? text.text : ""}
        </p>
      </div>
    );
  }

  return (
    <div className="flex gap-2.5">
      <span className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full bg-field text-ink-secondary">
        <Bot className="size-3.5" aria-hidden="true" />
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-3">
        <p className="sr-only">Assistant said:</p>
        {message.blocks.map((b, i) => {
          switch (b.type) {
            case "text":
              return (
                <p key={i} className="pt-1 text-sm leading-relaxed whitespace-pre-line text-ink-primary">
                  {b.text}
                  {message.streaming && (
                    <span
                      aria-hidden="true"
                      className="ml-0.5 inline-block h-3.5 w-1.5 translate-y-0.5 bg-ink-muted motion-safe:animate-pulse"
                    />
                  )}
                </p>
              );
            case "flights":
              return <FlightsCard key={i} flights={b.flights} onPick={onPick} disabled={busy} />;
            case "prediction":
              return (
                <PredictionCard
                  key={i}
                  flight={b.flight}
                  result={b.result}
                  onShow={
                    onShowPrediction &&
                    (() => onShowPrediction(b.flight, b.result, { auto: false }))
                  }
                />
              );
            case "clarify":
              return <ClarifyChips key={i} options={b.options} onPick={onPick} disabled={busy} />;
            case "fallback":
              return <FallbackCard key={i} variant={variant} onUseSearch={onUseSearch} />;
          }
        })}
      </div>
    </div>
  );
}

function Thinking({ status }: { status: string }) {
  return (
    <div className="flex items-center gap-2.5" aria-label={status}>
      <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-field text-ink-secondary">
        <Bot className="size-3.5" aria-hidden="true" />
      </span>
      <span className="flex items-center gap-1" aria-hidden="true">
        {[0, 150, 300].map((d) => (
          <span
            key={d}
            className="size-1.5 rounded-full bg-ink-muted motion-safe:animate-bounce"
            style={{ animationDelay: `${d}ms` }}
          />
        ))}
      </span>
      <span className="text-xs text-ink-muted">{status}</span>
    </div>
  );
}

function IconButton({
  label,
  onClick,
  children,
}: {
  label: string;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      className="flex size-8 items-center justify-center rounded-(--radius-sm) text-ink-secondary transition-colors hover:bg-field hover:text-ink-primary"
    >
      {children}
    </button>
  );
}
