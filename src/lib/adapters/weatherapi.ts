/**
 * WeatherAPI.com adapter, implementing WeatherRepository.
 */
import { Weather, type WeatherCondition } from "../contracts";
import {
  ForecastUnavailableError,
  type RawForecastSource,
  type WeatherRepository,
} from "../ports";
import { fetchWithRetry, UpstreamError } from "./fetch-with-retry";

const BASE = "https://api.weatherapi.com/v1";
/** Free-plan maximum. */
const FORECAST_DAYS = 3;
/** The provider refreshes current conditions about every 15 minutes. */
const CACHE_TTL_MS = 10 * 60 * 1000;
/** A time this close to now is shown as current conditions, not a forecast. */
const NOW_WINDOW_MS = 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;
/** Service area is U.S. destinations (see service-area.ts). */
const COUNTRY = "United States of America";

/* ------------------------------------------------- provider response shapes */
// Only the fields this adapter reads; Weather.safeParse is the real gate.
// Current conditions and forecast hours share these field names.

interface WapiReading {
  temp_c?: number;
  temp_f?: number;
  is_day?: number;
  condition?: { text?: string; code?: number };
  wind_mph?: number;
  wind_degree?: number;
  wind_dir?: string;
  gust_mph?: number;
  vis_miles?: number;
  humidity?: number;
}

interface WapiForecast {
  location?: { name?: string; country?: string };
  current?: WapiReading & { last_updated_epoch?: number };
  forecast?: {
    forecastday?: { hour?: (WapiReading & { time_epoch?: number })[] }[];
  };
}

/* ------------------------------------------------------------------ mapping */

/** Condition codes: https://www.weatherapi.com/docs/weather_conditions.csv */
function mapCode(code: number | undefined): WeatherCondition {
  if (code === undefined) return "unknown";
  if (code === 1000) return "clear";
  if (code === 1003) return "partly-cloudy";
  if (code === 1006 || code === 1009) return "cloudy";
  if (code === 1087 || (code >= 1273 && code <= 1282)) return "thunderstorm";
  if ((code >= 1012 && code <= 1048) || code === 1135 || code === 1147) return "fog";
  if (
    [1066, 1069, 1114, 1117].includes(code) ||
    (code >= 1204 && code <= 1237) ||
    (code >= 1249 && code <= 1264)
  )
    return "snow";
  if (
    code === 1063 ||
    code === 1072 ||
    (code >= 1150 && code <= 1201) ||
    (code >= 1240 && code <= 1246)
  )
    return "rain";
  return "unknown";
}

function toWeather(
  airport: string,
  place: string,
  kind: Weather["kind"],
  epochSeconds: number,
  r: WapiReading,
): Weather | null {
  const parsed = Weather.safeParse({
    airport,
    kind,
    place,
    condition: mapCode(r.condition?.code),
    description: r.condition?.text?.trim() || "Conditions not reported",
    isDaytime: r.is_day !== 0,
    temperatureF: r.temp_f,
    temperatureC: r.temp_c,
    windMph: r.wind_mph,
    windDirection: r.wind_dir,
    windDegree: r.wind_degree,
    // The provider always reports a gust; only show one above the sustained wind.
    windGustMph:
      r.gust_mph !== undefined && r.wind_mph !== undefined && r.gust_mph > r.wind_mph
        ? r.gust_mph
        : undefined,
    visibilityMiles: r.vis_miles,
    humidityPercent: r.humidity,
    time: new Date(epochSeconds * 1000).toISOString(),
  });
  return parsed.success ? parsed.data : null;
}

/** Current conditions, or the forecast hour containing `at`. */
function pick(airport: string, body: WapiForecast, at: Date | undefined): Weather | null {
  const { location, current } = body;
  if (location?.country !== COUNTRY || !location.name) return null;

  if (!at || at.getTime() - Date.now() <= NOW_WINDOW_MS) {
    if (!current?.last_updated_epoch) return null;
    return toWeather(airport, location.name, "current", current.last_updated_epoch, current);
  }

  const target = Math.floor(at.getTime() / HOUR_MS) * HOUR_MS;
  const hour = body.forecast?.forecastday
    ?.flatMap((day) => day.hour ?? [])
    .find((h) => h.time_epoch !== undefined && h.time_epoch * 1000 === target);
  if (!hour?.time_epoch) {
    throw new ForecastUnavailableError(
      `Forecast not available yet — it covers today and the next ${FORECAST_DAYS - 1} days.`,
    );
  }
  return toWeather(airport, location.name, "forecast", hour.time_epoch, hour);
}

/* ------------------------------------------------------------------ adapter */

export function createWeatherApi(apiKey: string): WeatherRepository & RawForecastSource {
  // Per-instance and best-effort on serverless; protects the free-plan quota.
  // null = the provider has no U.S. report for this code.
  const cache = new Map<string, { expires: number; body: WapiForecast | null }>();

  async function load(airport: string): Promise<WapiForecast | null> {
    const hit = cache.get(airport);
    if (hit && hit.expires > Date.now()) return hit.body;

    const query = new URLSearchParams({
      key: apiKey,
      q: `iata:${airport}`,
      days: String(FORECAST_DAYS),
      aqi: "no",
      alerts: "no",
    });
    let body: WapiForecast | null;
    try {
      const res = await fetchWithRetry(`${BASE}/forecast.json?${query}`, {
        cache: "no-store",
      });
      body = (await res.json()) as WapiForecast;
    } catch (cause) {
      // 400 = no matching location (provider code 1006).
      if (cause instanceof UpstreamError && cause.status === 400) {
        body = null;
      } else {
        // Never rethrow the raw cause — it could carry the keyed URL.
        throw cause instanceof UpstreamError
          ? new UpstreamError(`WeatherAPI ${cause.message}`, cause.status)
          : new UpstreamError("WeatherAPI response unreadable");
      }
    }
    cache.set(airport, { expires: Date.now() + CACHE_TTL_MS, body });
    return body;
  }

  return {
    async conditions(airport: string, at?: Date) {
      const body = await load(airport);
      return body ? pick(airport, body, at) : null;
    },
    forecast: load,
  };
}
