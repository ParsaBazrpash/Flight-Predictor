"use client";


import { CalendarDays, Plane, PlaneLanding, PlaneTakeoff, Search } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { useLookup, type LookupState } from "@/components/lookup-state";
import type {
  Flight,
  FlightSearchResponse,
  PredictResponse,
} from "@/lib/contracts";
import { formatDfwTime } from "@/lib/format";
import { formatPercent, riskBand } from "@/lib/risk";
import { SERVICE_AREA } from "@/lib/service-area";
import { GivenInputs, ModelInputList } from "@/components/model-inputs";
import { WeatherPanel } from "@/components/weather-panel";
export default function Home() {
  // Held above the page, so switching pages keeps the lookup (lookup-state.tsx).
  const { state, update, nextRequest, isCurrent } = useLookup();
  const { flightNumber, destination, date, phase, results, selected, error } = state;
  const setFlightNumber = (flightNumber: string) => update({ flightNumber });
  const setDestination = (destination: string) => update({ destination });
  const setDate = (date: string) => update({ date });
  const setPhase = (phase: LookupState["phase"]) => update({ phase });
  const setResults = (results: Flight[]) => update({ results });
  const setSelected = (selected: PredictResponse | null) => update({ selected });
  const setError = (error: string | null) => update({ error });

  const [predictingId, setPredictingId] = useState<string | null>(null);
  const summaryRef = useRef<HTMLDivElement>(null);


  async function search(event: FormEvent) {
    event.preventDefault();
    const id = nextRequest();
    setPhase("loading");
    setError(null);
    setSelected(null);
    setPredictingId(null);

    const body = {
      ...(flightNumber ? { flightNumber: flightNumber.toUpperCase() } : {}),
      ...(destination ? { destination: destination.toUpperCase() } : {}),
      ...(date ? { date } : {}),
    };

    const res = await fetch("/api/flights/search", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const json = await res.json();
    if (!isCurrent(id)) return;

    if (!res.ok) {
      setError(json.error?.message ?? "Search failed.");
      setResults([]);
    } else {
      setResults((json as FlightSearchResponse).flights);
    }
    setPhase("done");
  }

  async function predict(flightId: string) {
    const id = nextRequest();
    setError(null);
    setPredictingId(flightId);
    const res = await fetch("/api/predict", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ flightId }),
    });
    const json = await res.json();
    if (!isCurrent(id)) return;

    setPredictingId(null);
    if (!res.ok) {
      setError(json.error?.message ?? "Prediction failed.");
      return;
    }
    setSelected(json as PredictResponse);
  }

  const activeId = selected
    ? selected.kind === "prediction"
      ? selected.prediction.flightId
      : selected.flightId
    : null;
  const activeFlight = results.find((flight) => flight.id === activeId) ?? null;
  const pendingFlight = results.find((flight) => flight.id === predictingId) ?? null;
  // Weather follows the flight in focus, else the first search result — so the
  // destination appears as soon as a search returns. Before any search, Dallas alone.
  const weatherFlight = pendingFlight ?? activeFlight ?? results[0] ?? null;

  useEffect(() => {
    if (!selected && !predictingId) return;
    summaryRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [selected, predictingId]);

  return (
    <div className="flex min-h-full flex-1 flex-col">
      <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-8 sm:px-6 sm:py-10">
        <form
          onSubmit={search}
          className="rounded-[--radius] border border-border-hairline bg-surface p-6 shadow-card sm:p-8"
        >
          <div className="max-w-xl">
            <h2 className="text-lg font-semibold tracking-tight">Search flights</h2>
            <p className="mt-1 text-sm text-ink-secondary">
              Look up a flight by number or destination. Covers departures from {SERVICE_AREA.originLabel} ({SERVICE_AREA.origins.join(", ")}) to U.S. destinations. Leave the date empty for today.
            </p>
          </div>

          <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Field
              id="flight-number"
              label="Flight number"
              value={flightNumber}
              onChange={setFlightNumber}
              placeholder="AA1234"
              icon={<Plane className="size-4" aria-hidden="true" />}
              autoComplete="off"
            />
            <Field
              id="origin"
              label="From"
              value={SERVICE_AREA.originLabel}
              onChange={() => {}}
              readOnly
              placeholder="DFW"
              icon={<PlaneTakeoff className="size-4" aria-hidden="true" />}
              autoComplete="off"
            />
            <Field
              id="destination"
              label="To"
              value={destination}
              onChange={setDestination}
              placeholder="ORD"
              icon={<PlaneLanding className="size-4" aria-hidden="true" />}
              autoComplete="off"
            />
            <Field
              id="date"
              label="Date"
              type="date"
              value={date}
              onChange={setDate}
              placeholder=""
              icon={<CalendarDays className="size-4" aria-hidden="true" />}
              autoComplete="off"
            />
          </div>

          <button
            type="submit"
            disabled={phase === "loading"}
            className="mt-6 inline-flex h-10 w-full items-center justify-center gap-2 rounded-[--radius-sm] bg-accent px-4 text-sm font-medium text-accent-ink transition-colors hover:brightness-110 disabled:opacity-50 sm:w-auto"
          >
            <Search className="size-4" aria-hidden="true" />
            {phase === "loading" ? "Searching…" : "Search Flight"}
          </button>
        </form>

        {error && (
          <p
            role="alert"
            className="mt-6 flex items-start gap-3 rounded-[--radius] border border-border-hairline bg-surface p-4 text-sm shadow-card"
          >
            <span
              aria-hidden="true"
              className="mt-1.5 size-2 shrink-0 rounded-full"
              style={{ background: "var(--risk-high)" }}
            />
            <span>{error}</span>
          </p>
        )}

        <WeatherPanel
          origin={weatherFlight?.origin ?? SERVICE_AREA.origins[0]}
          destination={weatherFlight?.destination ?? null}
          departureTime={weatherFlight?.scheduledDeparture}
          arrivalTime={weatherFlight?.scheduledArrival}
        />

        {/* UC1 exception: no matching flights. */}
        {phase === "done" && results.length === 0 && !error && (
          <section className="mt-6 rounded-[--radius] border border-border-hairline bg-surface px-6 py-10 text-center shadow-card">
            <h2 className="text-base font-semibold">No Flights Found</h2>
            <p className="mt-1 text-sm text-ink-secondary">
              Try another flight number or route.
            </p>
          </section>
        )}

        {results.length > 0 && (
          <section className="mt-6 overflow-hidden rounded-[--radius] border border-border-hairline bg-surface shadow-card">
            <div className="flex items-baseline justify-between border-b border-border-hairline px-5 py-3">
              <h2 className="text-sm font-semibold">Matching flights</h2>
              <p className="text-xs tabular-nums text-ink-muted">{results.length}</p>
            </div>
            <ul className="divide-y divide-[--border]">
              {results.map((flight) => {
                const isActive = flight.id === activeId;
                const isPending = flight.id === predictingId;
                return (
                  <li
                    key={flight.id}
                    className={`flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between ${
                      isActive ? "bg-accent-soft" : ""
                    }`}
                    style={
                      isActive
                        ? { boxShadow: "inset 3px 0 0 var(--accent-badge)" }
                        : undefined
                    }
                  >
                    <div className="min-w-0">
                      <p className="font-medium tracking-tight">
                        {flight.flightNumber}
                        <span className="text-ink-muted"> · </span>
                        {flight.origin}
                        <span className="text-ink-muted"> → </span>
                        {flight.destination}
                      </p>
                      <p className="mt-0.5 text-sm text-ink-secondary">
                        {flight.airline}
                        <span className="text-ink-muted"> · </span>
                        {formatWhen(flight.scheduledDeparture)}
                        <span className="text-ink-muted"> · </span>
                        {labelStatus(flight.status)}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => predict(flight.id)}
                      disabled={predictingId !== null}
                      aria-pressed={isActive}
                      className={
                        isActive
                          ? "inline-flex h-9 min-w-28 shrink-0 items-center justify-center rounded-[--radius-sm] border border-border-hairline bg-surface px-4 text-sm font-medium text-ink-secondary disabled:opacity-50"
                          : "inline-flex h-10 min-w-28 shrink-0 items-center justify-center rounded-[--radius-sm] bg-accent px-4 text-sm font-medium text-accent-ink transition-colors hover:brightness-110 disabled:opacity-50"
                      }
                    >
                      {isPending ? "Predicting…" : isActive ? "Predicted" : "Predict"}
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        )}

        {(selected || predictingId) && (
          <div ref={summaryRef}>
            {predictingId ? (
              <PendingSummary flight={pendingFlight} />
            ) : (
              selected && <RiskSummary result={selected} flight={activeFlight} />
            )}
          </div>
        )}
      </main>
    </div>
  );
}

function Field({
  id,
  label,
  value,
  onChange,
  placeholder,
  icon,
  autoComplete,
  type = "text",
  readOnly = false,
}: {
  id: string;
  label: string;
  type?: "text" | "date";
  readOnly?: boolean;
  value: string;
  onChange: (v: string) => void;
  placeholder: string;
  icon: ReactNode;
  autoComplete: string;
}) {
  return (
    <div>
      <label htmlFor={id} className="text-sm font-medium text-ink-secondary">
        {label}
      </label>
      <div className="relative mt-1.5">
        <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-ink-muted">
          {icon}
        </span>
        <input
          id={id}
          type={type}
          value={value}
          readOnly={readOnly}
          onChange={(e) => onChange(e.target.value.toUpperCase())}
          placeholder={placeholder}
          autoComplete={autoComplete}
          autoCapitalize="characters"
          spellCheck={false}
          className="h-11 w-full rounded-[--radius-sm] border border-border-hairline bg-field pr-3 pl-10 text-sm text-ink-primary placeholder:text-ink-muted read-only:cursor-default read-only:text-ink-secondary"
        />
      </div>
    </div>
  );
}

function PendingSummary({ flight }: { flight: Flight | null }) {
  return (
    <section className="mt-6 rounded-[--radius] border border-border-hairline bg-surface p-6 shadow-card">
      <h2 className="text-sm font-semibold">Delay probability</h2>
      <p className="mt-1 text-sm text-ink-secondary">
        {flight
          ? `${flight.flightNumber} · ${flight.origin} → ${flight.destination}`
          : "Calculating delay probability."}
      </p>
      <p className="mt-6 text-sm text-ink-muted">Calculating…</p>
    </section>
  );
}

function RiskSummary({
  result,
  flight,
}: {
  result: PredictResponse | null;
  flight: Flight | null;
}) {
  if (result?.kind === "actual") {
    return (
      <section className="mt-8 rounded-[--radius] border border-border-hairline bg-surface p-6 shadow-card">
        <h2 className="text-base font-semibold tracking-tight">Actual status</h2>
        <p className="mt-1 text-sm text-ink-secondary">
          {flight
            ? `${flight.flightNumber} · ${flight.origin} → ${flight.destination}`
            : "This flight"}{" "}
          has already departed.
        </p>
        <p className="mt-5 text-3xl font-semibold tracking-tight">
          {labelStatus(result.status)}
        </p>
      </section>
    );
  }

  const prediction = result?.kind === "prediction" ? result.prediction : null;
  const factors = prediction?.explanation.factors ?? [];
  const confidence = prediction?.explanation.confidence;
  const hasExplanation =
    confidence !== undefined || factors.length > 0;
  // Only what the model was given: a blank input played no part.
  const given =
    prediction?.inputs &&
    Object.fromEntries(
      Object.entries(prediction.inputs).filter(([, value]) => value !== null),
    );

  return (
    <section className="mt-6 overflow-hidden rounded-[--radius] border border-border-hairline bg-surface shadow-card">
      {prediction?.cached && prediction.lastUpdated && (
        <p className="border-b border-border-hairline px-6 py-3 text-sm text-ink-secondary">
          Cached result · last updated{" "}
          {new Date(prediction.lastUpdated).toLocaleString()}
        </p>
      )}

      <div className="grid lg:grid-cols-[minmax(16rem,22rem)_1fr]">
        <div className="border-b border-border-hairline p-6 lg:border-r lg:border-b-0">
          <h2 className="text-sm font-semibold">Delay probability</h2>
          <p className="mt-1 text-sm text-ink-secondary">
            {flight
              ? `${flight.flightNumber} · ${flight.origin} → ${flight.destination}, ${formatDfwTime(
                  flight.scheduledDeparture,
                  { minute: "2-digit" },
                )}`
              : "Select a flight to calculate it."}
          </p>
          <div className="mt-6">
            {prediction ? (
              <RiskValue probability={prediction.delayProbability} />
            ) : (
              <EmptyValue />
            )}
          </div>
        </div>

        <div className="space-y-6 p-6">
          {prediction && hasExplanation && (
            <Explanation confidence={confidence} factors={factors} />
          )}
          {prediction ? (
            given ? (
              <GivenInputs
                inputs={given}
                reading={prediction.weatherReading}
                flight={flight}
              />
            ) : hasExplanation ? null : (
              <p className="text-sm text-ink-secondary">
                The model returned a delay probability without a confidence score
                or contributing factors.
              </p>
            )
          ) : (
            <div>
              <h3 className="text-sm font-semibold">Explanation</h3>
              <p className="mt-2 max-w-md text-sm text-ink-secondary">
                Confidence and contributing factors appear here when the model
                provides them.
              </p>
            </div>
          )}
        </div>
      </div>

      {given && (
        <details className="border-t border-border-hairline px-6 py-4">
          <summary className="cursor-pointer text-sm font-semibold">
            All model values ({Object.keys(given).length})
          </summary>
          <ModelInputList inputs={given} className="md:grid md:grid-cols-2 md:gap-x-10" />
        </details>
      )}

      {prediction && (
        <p className="border-t border-border-hairline px-6 py-3 text-xs text-ink-muted">
          Model {prediction.modelVersion} · generated{" "}
          {new Date(prediction.generatedAt).toLocaleString()}
        </p>
      )}
    </section>
  );
}

function Explanation({
  confidence,
  factors,
}: {
  confidence: number | undefined;
  factors: { name: string; impact: number }[];
}) {
  return (
    <div>
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <h3 className="text-sm font-semibold">
          {factors.length > 0 ? "Contributing factors" : "Confidence"}
        </h3>
        {confidence !== undefined && factors.length > 0 && (
          <p className="text-sm text-ink-secondary">
            Confidence{" "}
            <span className="font-semibold tabular-nums text-ink-primary">
              {formatPercent(confidence)}
            </span>
          </p>
        )}
      </div>

      {confidence !== undefined && factors.length === 0 && (
        <p className="mt-4 text-3xl font-semibold tracking-tight tabular-nums">
          {formatPercent(confidence)}
        </p>
      )}

      {factors.length > 0 && (
        <>
          <p className="mt-1 text-xs text-ink-muted">
            Positive values increase delay risk.
          </p>
          <ul className="mt-4 divide-y divide-[--border]">
            {factors.map((factor) => (
              <li
                key={factor.name}
                className="flex items-baseline justify-between gap-4 py-2.5 text-sm"
              >
                <span className="text-ink-secondary">{factor.name}</span>
                <span className="tabular-nums text-ink-primary">
                  {factor.impact >= 0 ? "+" : ""}
                  {factor.impact.toFixed(2)}
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

function EmptyValue() {
  return (
    <div>
      <p className="text-5xl font-semibold tracking-tight text-ink-muted">—</p>
      <p className="mt-3 text-sm text-ink-muted">Awaiting a flight</p>
      <div className="mt-5 h-1.5 rounded-full bg-field" aria-hidden="true" />
    </div>
  );
}

/**
 * Severity swatch is always accompanied by its text label and the percentage.
 * Color never carries the meaning on its own.
 */
function RiskValue({ probability }: { probability: number }) {
  const band = riskBand(probability);
  return (
    <div>
      <p className="text-6xl font-bold tracking-tight tabular-nums">
        {formatPercent(probability)}
      </p>
      <p className="mt-3 flex items-center gap-2 text-sm text-ink-secondary">
        <span
          aria-hidden="true"
          className="size-2.5 rounded-full"
          style={{ background: `var(${band.cssVar})` }}
        />
        {band.label} · chance of departing 15+ minutes late
      </p>
      <div
        className="mt-5 h-2 overflow-hidden rounded-full"
        style={{ background: "var(--gridline)" }}
        aria-hidden="true"
      >
        <div
          className="h-full rounded-full"
          style={{
            width: formatPercent(probability),
            background: `var(${band.cssVar})`,
          }}
        />
      </div>
    </div>
  );
}

function formatWhen(iso: string) {
  return new Date(iso).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

function labelStatus(status: string) {
  return status.charAt(0).toUpperCase() + status.slice(1);
}
