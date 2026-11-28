"use client";

/**
 * Renderers for the structured parts of an assistant reply.
 *
 * Every card shows only what the backend contract returns. Severity colour is
 * always paired with its label and percentage (design system rule).
 */
import { ArrowRight, CloudOff, PanelLeft, Search } from "lucide-react";
import Link from "next/link";
import type { Flight, PredictResponse } from "@/lib/contracts";
import { formatDfwTime } from "@/lib/format";
import { formatPercent, riskBand } from "@/lib/risk";
import type { ChatVariant } from "./types";

/** Follow-up sent when the user picks a flight from a results card. */
function promptForFlight(f: Flight) {
  const day = formatDfwTime(f.scheduledDeparture, { weekday: "short", hour: undefined, timeZoneName: undefined });
  return `Check the delay risk for ${f.flightNumber} on ${day}`;
}

/** Departures the model covers. The search form also offers DAL. */
const PREDICTABLE_ORIGINS = new Set(["DFW"]);

const card =
  "rounded-(--radius) border border-border-hairline bg-surface overflow-hidden";

export function FlightsCard({
  flights,
  onPick,
  disabled,
}: {
  flights: Flight[];
  onPick: (prompt: string) => void;
  disabled: boolean;
}) {
  return (
    <div className={card}>
      <ul className="divide-y divide-(--border)">
        {flights.map((f) => {
          const predictable = PREDICTABLE_ORIGINS.has(f.origin) && f.status === "scheduled";
          return (
            <li key={f.id} className="flex items-center justify-between gap-3 px-3.5 py-3">
              <div className="min-w-0">
                <p className="text-sm font-medium tracking-tight">
                  {f.flightNumber}
                  <span className="text-ink-muted"> · </span>
                  {f.origin}
                  <span className="text-ink-muted"> → </span>
                  {f.destination}
                </p>
                <p className="mt-0.5 truncate text-xs text-ink-secondary">
                  {f.airline}
                  <span className="text-ink-muted"> · </span>
                  <span className="tabular-nums">{formatWhen(f.scheduledDeparture)}</span>
                </p>
              </div>
              {predictable ? (
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => onPick(promptForFlight(f))}
                  aria-label={`Check delay risk for ${f.flightNumber}`}
                  className="inline-flex h-8 shrink-0 items-center gap-1 rounded-(--radius-sm) border border-border-hairline bg-field px-2.5 text-xs font-medium text-ink-primary transition-colors hover:bg-accent-soft disabled:opacity-50"
                >
                  Check delay
                  <ArrowRight className="size-3.5" aria-hidden="true" />
                </button>
              ) : (
                // A departed or cancelled flight has a status, not a coverage gap.
                <span className="shrink-0 text-xs text-ink-muted">
                  {f.status === "scheduled" ? "Not covered" : label(f.status)}
                </span>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export function PredictionCard({
  flight,
  result,
  onShow,
}: {
  flight: Flight;
  result: PredictResponse;
  /** Opens the full details in the main view, when there is one. */
  onShow?: () => void;
}) {
  const showButton = onShow && (
    <button
      type="button"
      onClick={onShow}
      className="flex w-full items-center gap-1.5 border-t border-border-hairline px-4 py-2.5 text-left text-xs font-medium text-ink-primary transition-colors hover:bg-accent-soft"
    >
      <PanelLeft className="size-3.5" aria-hidden="true" />
      Show full details
    </button>
  );

  const route = (
    <p className="text-xs text-ink-secondary">
      <span className="font-medium text-ink-primary">{flight.flightNumber}</span>
      <span className="text-ink-muted"> · </span>
      {flight.origin} → {flight.destination}
      <span className="text-ink-muted"> · </span>
      <span className="tabular-nums">{formatWhen(flight.scheduledDeparture)}</span>
    </p>
  );

  // UC2 exception: already departed — show the actual status, not a prediction.
  if (result.kind === "actual") {
    return (
      <div className={`${card} p-4`}>
        {route}
        <p className="mt-3 text-xs font-medium text-ink-muted uppercase tracking-wide">
          Actual status
        </p>
        <p className="mt-1 text-2xl font-semibold tracking-tight">{label(result.status)}</p>
        {result.actualDelayMinutes !== undefined && (
          <p className="mt-1 text-sm text-ink-secondary tabular-nums">
            Left {result.actualDelayMinutes} min after schedule
          </p>
        )}
        {showButton && <div className="-mx-4 mt-4 -mb-4">{showButton}</div>}
      </div>
    );
  }

  const p = result.prediction;
  const band = riskBand(p.delayProbability);
  const { confidence, factors } = p.explanation;

  return (
    <div className={card}>
      <div className="p-4">
        {route}
        <div className="mt-3 flex items-end justify-between gap-4">
          <div>
            <p className="text-4xl font-bold tracking-tight tabular-nums">
              {formatPercent(p.delayProbability)}
            </p>
            <p className="mt-0.5 text-xs text-ink-secondary">chance of leaving 15+ min late</p>
          </div>
          <p className="flex items-center gap-1.5 pb-1 text-sm font-medium text-ink-secondary">
            <span
              aria-hidden="true"
              className="size-2.5 rounded-full"
              style={{ background: `var(${band.cssVar})` }}
            />
            {band.label} risk
          </p>
        </div>
        <div
          className="mt-3 h-1.5 overflow-hidden rounded-full"
          style={{ background: "var(--gridline)" }}
          aria-hidden="true"
        >
          <div
            className="h-full rounded-full"
            style={{ width: formatPercent(p.delayProbability), background: `var(${band.cssVar})` }}
          />
        </div>
      </div>
      {/* The model ran without weather (beyond the 3-day forecast, or WeatherAPI failed). */}
      {p.weatherReading === undefined && (
        <p className="border-t border-border-hairline px-4 py-2.5 text-xs text-ink-secondary">
          No weather forecast was available for this flight, so this estimate is less reliable.
          Forecasts cover about three days ahead.
        </p>
      )}
      {/* UC4 exceptions: say plainly when confidence/factors are absent. */}
      {confidence === undefined && !factors?.length && (
        <p className="border-t border-border-hairline px-4 py-2.5 text-xs text-ink-muted">
          Confidence and contributing factors aren&apos;t available for this prediction.
        </p>
      )}
      {showButton}
    </div>
  );
}

export function ClarifyChips({
  options,
  onPick,
  disabled,
}: {
  options: string[];
  onPick: (prompt: string) => void;
  disabled: boolean;
}) {
  return (
    <div className="flex flex-wrap gap-2">
      {options.map((o) => (
        <button
          key={o}
          type="button"
          disabled={disabled}
          onClick={() => onPick(o)}
          className="rounded-full border border-border-hairline bg-surface px-3 py-1.5 text-xs text-ink-primary transition-colors hover:bg-accent-soft disabled:opacity-50"
        >
          {o}
        </button>
      ))}
    </div>
  );
}

/** UC5 / NFR 3: LLM unavailable — degrade to the standard search interface. */
export function FallbackCard({
  variant,
  onUseSearch,
}: {
  variant: ChatVariant;
  onUseSearch?: () => void;
}) {
  const action =
    "inline-flex h-9 items-center gap-2 rounded-(--radius-sm) bg-accent px-3.5 text-sm font-medium text-accent-ink transition-colors hover:brightness-110";
  return (
    <div role="alert" className={`${card} p-4`}>
      <div className="flex items-start gap-3">
        <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full bg-field text-ink-secondary">
          <CloudOff className="size-4" aria-hidden="true" />
        </span>
        <div>
          <p className="text-sm font-semibold">The assistant isn&apos;t available right now</p>
          <p className="mt-1 text-sm text-ink-secondary">
            You can still look up flights and get delay predictions with the search form.
          </p>
          <div className="mt-3">
            {variant === "page" || !onUseSearch ? (
              <Link href="/" className={action}>
                <Search className="size-4" aria-hidden="true" />
                Go to flight search
              </Link>
            ) : (
              <button type="button" onClick={onUseSearch} className={action}>
                <Search className="size-4" aria-hidden="true" />
                Use flight search
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

/** Dallas time, matching what the assistant says. The date too: lists can span weeks. */
function formatWhen(iso: string) {
  return formatDfwTime(iso, { minute: "2-digit" });
}

function label(status: string) {
  return status.charAt(0).toUpperCase() + status.slice(1);
}
