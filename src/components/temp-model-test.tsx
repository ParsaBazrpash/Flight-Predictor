"use client";

/**
 * TEMP-MODEL-TEST — temporary test panel for the Flask model service, not a product
 * feature. Delete with the rest of the harness: `grep -r TEMP-MODEL-TEST src`.
 */
import { useState } from "react";
import type { ModelTestResponse } from "@/lib/adapters/flask-model-test";
import { formatPercent, riskBand } from "@/lib/risk";

type Source = ModelTestResponse["source"];

type Run =
  | { status: "idle" }
  | { status: "running"; source: Source }
  | { status: "done"; data: ModelTestResponse }
  | { status: "failed"; message: string; backendDown: boolean };

const SOURCE_LABEL: Record<Source, string> = {
  sample: "TEMP: Run with sample data",
  live: "TEMP: Run with live data",
};

export function TempModelTest() {
  const [run, setRun] = useState<Run>({ status: "idle" });

  async function start(source: Source) {
    setRun({ status: "running", source });
    try {
      const res = await fetch("/api/temp-model-test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ source }),
      });
      const json = await res.json();
      setRun(
        res.ok
          ? { status: "done", data: json as ModelTestResponse }
          : {
              status: "failed",
              message: json.error?.message ?? "The test failed.",
              backendDown: json.error?.code === "PREDICTION_UNAVAILABLE",
            },
      );
    } catch {
      setRun({ status: "failed", message: "The test failed.", backendDown: false });
    }
  }

  return (
    <section
      aria-label="Temporary model API test"
      className="mt-6 overflow-hidden rounded-(--radius) border-2 border-dashed border-ink-muted bg-surface"
    >
      <p
        className="border-b-2 border-dashed border-ink-muted px-5 py-2 text-xs font-bold uppercase tracking-wider"
        style={{
          backgroundImage:
            "repeating-linear-gradient(-45deg, var(--gridline) 0 10px, transparent 10px 20px)",
        }}
      >
        Temporary · Model API test · Remove before release
      </p>

      <div className="p-5">
        <p className="max-w-2xl text-sm text-ink-secondary">
          Runs the trained model through the Flask backend. <strong>Sample</strong> uses a
          made-up flight and forecast. <strong>Live</strong> uses the next real DFW departure,
          WeatherAPI&rsquo;s forecast and AeroDataBox schedule counts, and can use 4 of the
          400 monthly AeroDataBox units. Results are not logged.
        </p>

        <div className="mt-4 flex flex-wrap gap-3">
          {(Object.keys(SOURCE_LABEL) as Source[]).map((source) => (
            <button
              key={source}
              type="button"
              onClick={() => start(source)}
              disabled={run.status === "running"}
              className="inline-flex h-10 items-center justify-center rounded-(--radius-sm) border-2 border-dashed border-ink-primary bg-field px-4 text-sm font-semibold text-ink-primary transition-colors hover:bg-surface disabled:opacity-50"
            >
              {run.status === "running" && run.source === source
                ? "Running model…"
                : SOURCE_LABEL[source]}
            </button>
          ))}
        </div>

        {run.status === "failed" && (
          <div role="alert" className="mt-4 text-sm">
            <p className="font-semibold">{run.message}</p>
            {run.backendDown && (
              <p className="mt-1 text-ink-secondary">
                Is the backend running? From <code>backend/</code>:{" "}
                <code>.venv/bin/flask --app app run --port 5001</code>
              </p>
            )}
          </div>
        )}

        {run.status === "done" && <ModelTestResult data={run.data} />}
      </div>
    </section>
  );
}

function ModelTestResult({ data: { source, flight, result } }: { data: ModelTestResponse }) {
  const band = riskBand(result.delayProbability);
  const reading = result.weatherReading;

  return (
    <div role="status" className="mt-5 grid gap-6 border-t border-border-hairline pt-5 md:grid-cols-2">
      <div>
        <p className="text-5xl font-bold tracking-tight tabular-nums">
          {formatPercent(result.delayProbability)}
        </p>
        <p className="mt-2 flex items-center gap-2 text-sm text-ink-secondary">
          <span
            aria-hidden="true"
            className="size-2.5 rounded-full"
            style={{ background: `var(${band.cssVar})` }}
          />
          {band.label} · chance of departing 15+ minutes late
        </p>

        <dl className="mt-5 space-y-2 text-sm">
          <div>
            <dt className="text-xs text-ink-muted">
              {source === "live" ? "Live flight" : "Sample flight"}
            </dt>
            <dd>
              {flight.flightNumber} · {flight.origin} → {flight.destination},{" "}
              {formatDfwTime(flight.scheduledDeparture, { minute: "2-digit" })}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-ink-muted">
              Weather reading used ({reading.kind}, {source === "live" ? "live" : "sample"})
            </dt>
            <dd>
              {reading.conditionText} ({reading.conditionCode}), wind {reading.windKph} kph from{" "}
              {reading.windDegree}°, {formatDfwTime(reading.time)}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-ink-muted">Model</dt>
            <dd>
              {result.modelVersion} · {new Date(result.generatedAt).toLocaleTimeString()}
            </dd>
          </div>
        </dl>
      </div>

      <div className="min-w-0">
        <h3 className="text-xs text-ink-muted">Inputs the model received</h3>
        <dl className="mt-1 divide-y divide-border-hairline text-sm">
          {Object.entries(result.features).map(([name, value]) => (
            <div key={name} className="flex items-baseline justify-between gap-4 py-1.5">
              <dt className="min-w-0 break-words text-ink-secondary">{name}</dt>
              <dd className="tabular-nums">{formatInput(value)}</dd>
            </div>
          ))}
        </dl>
      </div>
    </div>
  );
}

function formatInput(value: string | number | null) {
  if (value === null) return "Not available";
  return typeof value === "number" && !Number.isInteger(value) ? value.toFixed(2) : value;
}

function formatDfwTime(iso: string, extra: Intl.DateTimeFormatOptions = {}) {
  return new Date(iso).toLocaleString(undefined, {
    timeZone: "America/Chicago",
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    timeZoneName: "short",
    ...extra,
  });
}
