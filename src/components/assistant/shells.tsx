"use client";

/**
 * Layout prototypes for the UC5 assistant. Each one mounts the same
 * <AssistantChat>; only placement and entry point differ.
 *
 * The chat stays mounted while hidden so closing and reopening keeps the
 * conversation for the current visit (it is never persisted).
 */
import { MessageCircle, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { AssistantChat } from "./assistant-chat";

/** Shared: close the chat and hand the user to the standard search form. */
function focusSearchForm() {
  const input = document.getElementById("flight-number");
  input?.scrollIntoView({ behavior: "smooth", block: "center" });
  (input as HTMLInputElement | null)?.focus({ preventScroll: true });
}

function useOverlay() {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);

  const close = useCallback(() => {
    setOpen(false);
    triggerRef.current?.focus();
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, close]);

  return { open, setOpen, close, triggerRef };
}

/* ------------------------------------------------------- A: full page */

export function FullPageAssistant() {
  return (
    <div className="flex h-[calc(100dvh-4rem)] min-h-[28rem] flex-col">
      <AssistantChat variant="page" autoFocus />
    </div>
  );
}

/* ------------------------------------------------------- B: side panel */

/** Docked panel: on wide screens the page shifts left so both stay usable. */
export function SidePanelAssistant({ children }: { children: React.ReactNode }) {
  const { open, setOpen, close, triggerRef } = useOverlay();

  return (
    <>
      <div
        className={`flex flex-1 flex-col transition-[padding] duration-200 motion-reduce:transition-none ${
          open ? "lg:pr-[26rem]" : ""
        }`}
      >
        {children}
      </div>

      {/* Edge tab trigger */}
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen(true)}
        aria-expanded={open}
        aria-controls="assistant-panel"
        className={`fixed top-1/2 right-0 z-30 flex -translate-y-1/2 items-center gap-2 rounded-l-(--radius) bg-accent px-2.5 py-4 text-sm font-medium text-accent-ink shadow-card transition-opacity hover:brightness-110 [writing-mode:vertical-rl] ${
          open ? "pointer-events-none opacity-0" : ""
        }`}
      >
        <MessageCircle className="size-4 rotate-90" aria-hidden="true" />
        Ask the assistant
      </button>

      <aside
        id="assistant-panel"
        aria-label="Flight assistant"
        inert={!open}
        className={`fixed top-16 right-0 bottom-0 z-40 w-full border-l border-border-hairline bg-surface shadow-card transition-transform duration-200 motion-reduce:transition-none sm:w-[26rem] ${
          open ? "translate-x-0" : "translate-x-full"
        }`}
      >
        <AssistantChat
          variant="panel"
          autoFocus={open}
          onClose={close}
          onUseSearch={() => {
            setOpen(false);
            focusSearchForm();
          }}
        />
      </aside>
    </>
  );
}

/* ------------------------------------------------------- C: floating */

export function FloatingAssistant({ children }: { children: React.ReactNode }) {
  const { open, setOpen, close, triggerRef } = useOverlay();

  return (
    <>
      {children}

      <div
        id="assistant-popover"
        role="dialog"
        aria-label="Flight assistant"
        inert={!open}
        className={`fixed inset-0 z-40 origin-bottom-right overflow-hidden bg-surface transition-[opacity,transform] duration-150 motion-reduce:transition-none sm:inset-auto sm:right-6 sm:bottom-24 sm:h-[min(38rem,calc(100dvh-8rem))] sm:w-[24rem] sm:rounded-(--radius) sm:border sm:border-border-hairline sm:shadow-card ${
          open ? "scale-100 opacity-100" : "pointer-events-none scale-95 opacity-0"
        }`}
      >
        <AssistantChat
          variant="popover"
          autoFocus={open}
          onClose={close}
          onUseSearch={() => {
            setOpen(false);
            focusSearchForm();
          }}
        />
      </div>

      <button
        ref={triggerRef}
        type="button"
        onClick={() => (open ? close() : setOpen(true))}
        aria-expanded={open}
        aria-controls="assistant-popover"
        aria-label={open ? "Close assistant" : "Ask the flight assistant"}
        className={`fixed right-6 bottom-6 z-50 h-14 items-center gap-2 rounded-full bg-accent px-5 text-sm font-medium text-accent-ink shadow-card transition hover:brightness-110 ${
          open ? "hidden sm:flex" : "flex"
        }`}
      >
        {open ? (
          <X className="size-5" aria-hidden="true" />
        ) : (
          <>
            <MessageCircle className="size-5" aria-hidden="true" />
            <span>Ask about a flight</span>
          </>
        )}
      </button>
    </>
  );
}

