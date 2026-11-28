import type { Metadata } from "next";
import { ArrowRight, MessageCircle, PanelRight, RectangleHorizontal } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

export const metadata: Metadata = { title: "Assistant layout prototypes" };

/**
 * Review page for the three UC5 assistant layouts. Not linked from the main
 * navigation until the team picks one. All three share one chat component.
 */
const DESIGNS: {
  href: string;
  letter: string;
  name: string;
  icon: ReactNode;
  summary: string;
  pros: string[];
  cons: string[];
}[] = [
  {
    href: "/chat-designs/full-page",
    letter: "A",
    name: "Full page",
    icon: <RectangleHorizontal className="size-5" aria-hidden="true" />,
    summary: "The assistant gets its own page, reached from the main navigation.",
    pros: [
      "Most room for results and long answers",
      "Simplest to build, test and make accessible",
      "Clear separation from the search form",
    ],
    cons: [
      "Users leave the search page to use it",
      "Easy to overlook as an alternative interface",
    ],
  },
  {
    href: "/chat-designs/side-panel",
    letter: "B",
    name: "Side panel",
    icon: <PanelRight className="size-5" aria-hidden="true" />,
    summary: "Docked on the right edge of every page. On wide screens the page shifts over so both stay usable.",
    pros: [
      "Chat and search form visible side by side",
      "Fallback can hand off straight to the search form",
      "Tall panel suits flight lists",
    ],
    cons: [
      "Narrows the main page while open",
      "Full-screen on phones, so no side-by-side there",
    ],
  },
  {
    href: "/chat-designs/floating",
    letter: "C",
    name: "Floating button",
    icon: <MessageCircle className="size-5" aria-hidden="true" />,
    summary: "A launcher in the bottom-right corner opens a compact chat window over the page.",
    pros: [
      "Familiar pattern, always one click away",
      "Doesn't change the page layout",
    ],
    cons: [
      "Smallest space for cards and answers",
      "Covers part of the page while open",
      "Can overlap page content in the corner",
    ],
  },
];

export default function ChatDesigns() {
  return (
    <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-8 sm:px-6 sm:py-10">
      <h2 className="text-2xl font-semibold tracking-tight">Assistant layout prototypes</h2>
      <p className="mt-2 max-w-2xl text-sm text-ink-secondary">
        Three ways to place the conversational assistant (UC5). All three use the same live
        assistant, so compare placement, not content. Questions are sent to an external AI service.
      </p>

      <ul className="mt-8 grid gap-4 md:grid-cols-3">
        {DESIGNS.map((d) => (
          <li
            key={d.href}
            className="flex flex-col rounded-(--radius) border border-border-hairline bg-surface p-5 shadow-card"
          >
            <div className="flex items-center gap-3">
              <span className="flex size-10 items-center justify-center rounded-(--radius-sm) bg-accent-soft text-accent">
                {d.icon}
              </span>
              <div>
                <p className="text-xs font-medium text-ink-muted">Design {d.letter}</p>
                <h3 className="text-base font-semibold leading-tight">{d.name}</h3>
              </div>
            </div>
            <p className="mt-3 text-sm text-ink-secondary">{d.summary}</p>

            <h4 className="mt-4 text-xs font-semibold text-ink-primary">Strengths</h4>
            <ul className="mt-1.5 list-disc space-y-1 pl-4 text-sm text-ink-secondary">
              {d.pros.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
            <h4 className="mt-3 text-xs font-semibold text-ink-primary">Trade-offs</h4>
            <ul className="mt-1.5 list-disc space-y-1 pl-4 text-sm text-ink-secondary">
              {d.cons.map((c) => (
                <li key={c}>{c}</li>
              ))}
            </ul>

            <Link
              href={d.href}
              className="mt-5 inline-flex h-10 items-center justify-center gap-2 self-start rounded-(--radius-sm) bg-accent px-4 text-sm font-medium text-accent-ink transition-colors hover:brightness-110 md:mt-auto md:translate-y-0"
            >
              Open design {d.letter}
              <ArrowRight className="size-4" aria-hidden="true" />
            </Link>
          </li>
        ))}
      </ul>

      <section className="mt-8 rounded-(--radius) border border-border-hairline bg-surface p-5 text-sm text-ink-secondary">
        <h3 className="font-semibold text-ink-primary">What to try in each one</h3>
        <ul className="mt-2 list-disc space-y-1 pl-4">
          <li>The four suggested questions: flight list, unclear route, cancellation (not available), reasons (not available).</li>
          <li>Pick a flight from a list, then ask about &ldquo;the next one&rdquo;. Try an unknown flight number and a DAL departure.</li>
          <li>Stop a reply mid-stream, start a new conversation, and use the keyboard only (Tab, Enter, Esc).</li>
          <li>Resize to phone width: B and C become full-screen.</li>
        </ul>
      </section>
    </main>
  );
}
