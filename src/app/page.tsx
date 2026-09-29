"use client";

/**
 * UC1 (Flight Search & Selection) + UC2 (Calculate Delay Probability)
 * + UC4 (View Prediction Confidence and Factors).
 *
 * Deliberately plain: this is the working skeleton the team designs on top of,
 * not a finished interface.
 */
import { useState } from "react";
import type {
  Flight,
  FlightSearchResponse,
  PredictResponse,
} from "@/lib/contracts";
import { formatPercent, riskBand } from "@/lib/risk";

type Phase = "idle" | "loading" | "done";

export default function Home() {
  const [flightNumber, setFlightNumber] = useState("");
  const [origin, setOrigin] = useState("");
  const [destination, setDestination] = useState("");

  const [phase, setPhase] = useState<Phase>("idle");
  const [results, setResults] = useState<Flight[]>([]);
  const [selected, setSelected] = useState<PredictResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function search(event: React.FormEvent) {
    event.preventDefault();
    setPhase("loading");
    setError(null);
    setSelected(null);

    const body = {
      ...(flightNumber ? { flightNumber: flightNumber.toUpperCase() } : {}),
      ...(origin ? { origin: origin.toUpperCase() } : {}),
      ...(destination ? { destination: destination.toUpperCase() } : {}),
    };

    const res = await fetch("/api/flights/search", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const json = await res.json();

    if (!res.ok) {
      setError(json.error?.message ?? "Search failed.");
      setResults([]);
    } else {
      setResults((json as FlightSearchResponse).flights);
    }
    setPhase("done");
  }

  async function predict(flightId: string) {
    setError(null);
    const res = await fetch("/api/predict", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ flightId }),
    });
    const json = await res.json();
    if (!res.ok) {
      setError(json.error?.message ?? "Prediction failed.");
      return;
    }
    setSelected(json as PredictResponse);
  }

  return (
    <main className="mx-auto max-w-2xl px-4 py-10">
      <h1 className="text-2xl font-semibold">Flight Risk Predictor</h1>
      <p className="mt-1 text-sm text-ink-muted">
        Group 5 · RTX Predictive Analytics Application
      </p>

      <form onSubmit={search} className="mt-8 space-y-3">
        <div className="grid grid-cols-3 gap-3">
          <Field label="Flight no." value={flightNumber} onChange={setFlightNumber} placeholder="AA1234" />
          <Field label="From" value={origin} onChange={setOrigin} placeholder="DFW" />
          <Field label="To" value={destination} onChange={setDestination} placeholder="ORD" />
        </div>
        <button
          type="submit"
          disabled={phase === "loading"}
          className="rounded-[--radius-sm] bg-ink-primary px-4 py-2 text-sm text-surface disabled:opacity-50"
        >
          {phase === "loading" ? "Searching…" : "Search"}
        </button>
      </form>

      {error && (
        <p role="alert" className="mt-6 rounded-[--radius-sm] border p-3 text-sm" style={{ borderColor: "var(--risk-high)", color: "var(--risk-high)" }}>
          {error}
        </p>
      )}

      {/* UC1 exception: no matching flights. */}
      {phase === "done" && results.length === 0 && !error && (
        <p className="mt-6 text-sm text-ink-muted">No flights found.</p>
      )}

      {results.length > 0 && (
        <ul className="mt-6 divide-y divide-[--border]">
          {results.map((f) => (
            <li key={f.id} className="flex items-center justify-between py-3">
              <div>
                <p className="font-medium">
                  {f.flightNumber} · {f.origin} → {f.destination}
                </p>
                <p className="text-sm text-ink-muted">
                  {f.airline} · {new Date(f.scheduledDeparture).toLocaleString()}
                </p>
              </div>
              <button
                onClick={() => predict(f.id)}
                className="rounded-[--radius-sm] border border-border-hairline px-3 py-1.5 text-sm hover:bg-surface"
              >
                Predict
              </button>
            </li>
          ))}
        </ul>
      )}

      {selected && <Result result={selected} />}
    </main>
  );
}

function Field({
  label,
  value,
  onChange,
  placeholder,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder: string;
}) {
  return (
    <label className="block text-sm">
      <span className="text-ink-secondary">{label}</span>
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="mt-1 w-full rounded-[--radius-sm] border border-border-hairline bg-surface px-2 py-1.5"
      />
    </label>
  );
}

function Result({ result }: { result: PredictResponse }) {
  // UC2 exception: already-departed flights show actual status, not a prediction.
  if (result.kind === "actual") {
    return (
      <section className="mt-8 rounded-[--radius] border border-border-hairline bg-surface p-4">
        <h2 className="font-medium">Actual status</h2>
        <p className="mt-1 text-sm text-ink-secondary">
          This flight has already departed. Status: {result.status}.
        </p>
      </section>
    );
  }

  const p = result.prediction;

  return (
    <section className="mt-8 rounded-[--radius] border border-border-hairline bg-surface p-4">
      <h2 className="font-medium">Prediction</h2>

      {/* UC2 exception: offline path serves a cached result and must date it. */}
      {p.cached && p.lastUpdated && (
        <p className="mt-1 text-xs text-ink-muted">
          Cached · last updated {new Date(p.lastUpdated).toLocaleString()}
        </p>
      )}

      <div className="mt-4 space-y-3">
        <RiskRow label="Delay" probability={p.delayProbability} />
        {p.expectedDelayMinutes !== undefined && (
          <p className="text-sm text-ink-secondary">
            Expected delay:{" "}
            <span className="font-medium tabular-nums text-ink-primary">
              {p.expectedDelayMinutes} min
            </span>
          </p>
        )}
        <RiskRow label="Cancellation" probability={p.cancellationProbability} />
        <RiskRow label="Diversion" probability={p.diversionProbability} />
      </div>

      {/* UC4: confidence and factors are optional. When the backend omits them
          the prediction still renders — nothing here is ever invented. */}
      {p.explanation.confidence !== undefined && (
        <p className="mt-5 text-sm text-ink-secondary">
          Confidence: {formatPercent(p.explanation.confidence)}
        </p>
      )}
      {p.explanation.factors && p.explanation.factors.length > 0 && (
        <ul className="mt-2 space-y-1 text-sm text-ink-secondary">
          {p.explanation.factors.map((f) => (
            <li key={f.name} className="flex justify-between gap-4">
              <span>{f.name}</span>
              <span className="tabular-nums">
                {f.impact >= 0 ? "+" : ""}
                {f.impact.toFixed(2)}
              </span>
            </li>
          ))}
        </ul>
      )}

      <p className="mt-5 text-xs text-ink-muted">
        Model {p.modelVersion} · generated{" "}
        {new Date(p.generatedAt).toLocaleString()}
      </p>
    </section>
  );
}

/**
 * One risk measure. The severity swatch is always accompanied by its text label
 * and the percentage — color never carries the meaning on its own.
 */
function RiskRow({
  label,
  probability,
}: {
  label: string;
  probability: number;
}) {
  const band = riskBand(probability);
  return (
    <div className="flex items-center justify-between gap-4 text-sm">
      <span className="text-ink-secondary">{label}</span>
      <span className="flex items-center gap-2">
        <span
          aria-hidden="true"
          className="size-2.5 rounded-full"
          style={{ background: `var(${band.cssVar})` }}
        />
        <span className="text-ink-secondary">{band.label}</span>
        <span className="w-10 text-right font-medium tabular-nums">
          {formatPercent(probability)}
        </span>
      </span>
    </div>
  );
}
