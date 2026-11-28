"use client";

/**
 * The UC5 assistant, docked as a side panel beside the page (the layout the team
 * chose from the three prototypes). On wide screens the page shifts left so both
 * stay usable; on narrow ones the panel covers the page.
 *
 * The chat stays mounted while hidden, so closing and reopening keeps the
 * conversation for the current visit (it is never persisted).
 */
import { MessageCircle } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { useLookup } from "@/components/lookup-state";
import type { Flight, PredictResponse } from "@/lib/contracts";
import { AssistantChat } from "./assistant-chat";

/** Tailwind's `lg`: from here the page and the panel sit side by side. */
const SIDE_BY_SIDE = "(min-width: 1024px)";

/** Hand the user to the standard search form, on the home page. */
function focusSearchForm() {
  const input = document.getElementById("flight-number");
  input?.scrollIntoView({ behavior: "smooth", block: "center" });
  (input as HTMLInputElement | null)?.focus({ preventScroll: true });
}

/** Mounted in the root layout, so the conversation survives moving between pages. */
export function SidePanelAssistant({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const { showFlight } = useLookup();
  const pathname = usePathname();
  const router = useRouter();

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

  const showPrediction = useCallback(
    (flight: Flight, result: PredictResponse, { auto }: { auto: boolean }) => {
      // The lookup is updated wherever the user is, ready for the home page.
      showFlight(flight, result);
      if (auto) return;
      // Asked for from a card: take the user to it.
      if (pathname !== "/") router.push("/");
      if (!window.matchMedia(SIDE_BY_SIDE).matches) setOpen(false);
    },
    [showFlight, pathname, router],
  );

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
            if (pathname === "/") focusSearchForm();
            else router.push("/");
          }}
          onShowPrediction={showPrediction}
        />
      </aside>
    </>
  );
}
