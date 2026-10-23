"use client";

/**
 * Current weather at both ends of a flight — contextual flight information
 */
import {
  ArrowRight,
  Cloud,
  CloudFog,
  CloudLightning,
  CloudMoon,
  CloudOff,
  CloudRain,
  CloudSnow,
  CloudSun,
  Moon,
  Sun,
  type LucideIcon,
} from "lucide-react";
import { createElement, useEffect, useState } from "react";
import type { Weather, WeatherCondition, WeatherResponse } from "@/lib/contracts";

type Load =
  | { status: "loading" }
  /**
   * `fallback`: the flight's time is beyond the forecast window, so this is
   * today's current weather instead — the tile must say so.
   */
  | { status: "ready"; weather: Weather; fallback: boolean }
  | { status: "unavailable"; message: string };

/**
 * Fetches one airport's weather — current, or the forecast for `at`. When `at`
 * is beyond the forecast window, falls back to today's current conditions.
 * Refetches only when the airport or time changes.
 */
function useAirportWeather(airport: string | null, at?: string): Load {
  const key = airport ? `${airport}|${at ?? ""}` : null;
  const [result, setResult] = useState<{ key: string; load: Load } | null>(null);

  useEffect(() => {
    if (!airport || !key) return;
    let cancelled = false;
    const unavailable = (message = "Weather is unavailable.") =>
      ({ status: "unavailable", message }) as const;

    const get = async (time?: string) => {
      const query = new URLSearchParams({ airport, ...(time ? { at: time } : {}) });
      const res = await fetch(`/api/weather?${query}`);
      return { res, json: await res.json() };
    };

    (async () => {
      let { res, json } = await get(at);
      const fallback = json.error?.code === "FORECAST_OUT_OF_RANGE";
      // Served from the server's per-airport cache — no extra provider call.
      if (fallback) ({ res, json } = await get());
      if (cancelled) return;
      setResult({
        key,
        load: res.ok
          ? { status: "ready", weather: (json as WeatherResponse).weather, fallback }
          : unavailable(json.error?.message),
      });
    })()
      .catch(() => {
        if (!cancelled) setResult({ key, load: unavailable() });
      });
    return () => {
      cancelled = true;
    };
  }, [airport, at, key]);

  // A result for a different airport or time is stale — treat as still loading.
  return result && result.key === key ? result.load : { status: "loading" };
}

export function WeatherPanel({
  origin,
  destination,
  departureTime,
  arrivalTime,
}: {
  origin: string;
  /** Null until a search returns a flight. */
  destination: string | null;
  /** Scheduled times (ISO). Omitted → current conditions. */
  departureTime?: string;
  arrivalTime?: string;
}) {
  const originWeather = useAirportWeather(origin, departureTime);
  const destinationWeather = useAirportWeather(destination, arrivalTime);

  return (
    <section
      aria-label="Current weather"
      className="mt-6 overflow-hidden rounded-(--radius) border border-border-hairline bg-surface shadow-card"
    >
      <div className="grid items-center gap-2 p-2.5 sm:grid-cols-[1fr_auto_1fr]">
        <WeatherChip role="Departure" airport={origin} load={originWeather} />
        <ArrowRight
          className="mx-auto hidden size-4 text-ink-muted sm:block"
          aria-hidden="true"
        />
        {destination ? (
          <WeatherChip role="Arrival" airport={destination} load={destinationWeather} />
        ) : (
          <div className="flex h-16 items-center justify-center rounded-(--radius-sm) border border-dashed border-border-hairline px-4 text-center text-xs text-ink-muted">
            Search for a flight to see destination weather.
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 border-t border-border-hairline px-4 py-2 text-[11px] text-ink-muted">
        <p>Weather at departure and arrival · context only, not a prediction factor</p>
        <a
          href="https://www.weatherapi.com/"
          target="_blank"
          rel="noopener noreferrer"
          className="hover:text-ink-secondary"
        >
          Powered by WeatherAPI.com
        </a>
      </div>
    </section>
  );
}

function WeatherChip({
  role,
  airport,
  load,
}: {
  role: "Departure" | "Arrival";
  airport: string;
  load: Load;
}) {
  const w = load.status === "ready" ? load.weather : null;
  const fallback = load.status === "ready" && load.fallback;
  return (
    <article
      className="flex h-16 min-w-0 items-center gap-3 rounded-(--radius-sm) bg-field px-3"
      aria-busy={load.status === "loading"}
    >
      <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-accent-soft text-accent-badge">
        {w ? (
          <ConditionIcon condition={w.condition} isDaytime={w.isDaytime} />
        ) : load.status === "unavailable" ? (
          <CloudOff className="size-5 text-ink-muted" aria-hidden="true" />
        ) : (
          <span className="size-5 animate-pulse rounded-full bg-(--gridline)" />
        )}
      </span>

      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-semibold tracking-tight">
          <span className="mr-1.5 text-[10px] font-medium uppercase tracking-wider text-ink-muted">
            {role}
            {w && ` · ${whenLabel(w, fallback)}`}
          </span>
          {w && <span className="font-normal text-ink-secondary">{w.place} · </span>}
          {airport}
        </p>
        <p className="mt-0.5 truncate text-xs text-ink-secondary">
          {w
            ? w.description
            : load.status === "unavailable"
              ? load.message
              : "Loading weather…"}
        </p>
      </div>

      {w && (
        <div className="shrink-0 text-right">
          <p className="text-xl font-semibold leading-none tracking-tight tabular-nums">
            {Math.round(w.temperatureF)}°F
          </p>
          <p
            className="mt-1 text-[11px] tabular-nums text-ink-muted"
            title={
              fallback
                ? "No forecast yet for this flight's date — showing today's conditions"
                : w.kind === "current"
                  ? `Updated ${new Date(w.time).toLocaleTimeString()}`
                  : `Forecast for ${new Date(w.time).toLocaleString()}`
            }
          >
            {Math.round(w.windMph) === 0
              ? "Calm"
              : `${w.windDirection} ${Math.round(w.windMph)} mph`}
            {" · "}
            {Math.round(w.humidityPercent)}%
          </p>
        </div>
      )}
    </article>
  );
}

/**
 * "Now", "Today" (flight is beyond the forecast window, so these are today's
 * conditions), or the forecast hour — e.g. "Thu 3 PM". Always shown, so the
 * reading is never mistaken for the flight's own time.
 */
function whenLabel(w: Weather, fallback: boolean) {
  if (fallback) return "Today";
  if (w.kind === "current") return "Now";
  return new Date(w.time).toLocaleString(undefined, { weekday: "short", hour: "numeric" });
}

const ICONS: Record<WeatherCondition, [day: LucideIcon, night: LucideIcon]> = {
  clear: [Sun, Moon],
  "partly-cloudy": [CloudSun, CloudMoon],
  cloudy: [Cloud, Cloud],
  fog: [CloudFog, CloudFog],
  rain: [CloudRain, CloudRain],
  snow: [CloudSnow, CloudSnow],
  thunderstorm: [CloudLightning, CloudLightning],
  unknown: [Cloud, Cloud],
};

function ConditionIcon({
  condition,
  isDaytime,
}: {
  condition: WeatherCondition;
  isDaytime: boolean;
}) {
  const [day, night] = ICONS[condition];
  return createElement(isDaytime ? day : night, {
    className: "size-5",
    "aria-hidden": true,
  });
}
