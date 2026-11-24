/**
 * What the delay model was given. Not an explanation: the model does not say how much
 * any input mattered, so these are never shown as contributing factors (UC4, UC5).
 */
import type { Flight, ModelInputs, WeatherReading } from "@/lib/contracts";
import { formatDfwTime } from "@/lib/format";

/** Operating airlines in the training data. Any other shows its code. */
const AIRLINES: Record<string, string> = {
  "9E": "Endeavor Air",
  AA: "American",
  AS: "Alaska",
  B6: "JetBlue",
  DL: "Delta",
  EV: "ExpressJet",
  F9: "Frontier",
  MQ: "Envoy Air",
  NK: "Spirit",
  OH: "PSA Airlines",
  OO: "SkyWest",
  QX: "Horizon Air",
  UA: "United",
  YV: "Mesa Airlines",
  YX: "Republic Airways",
};

const mph = (metersPerSecond: number) => `${Math.round(metersPerSecond * 2.23694)} mph`;
const fahrenheit = (celsius: number) => `${Math.round((celsius * 9) / 5 + 32)}°F`;

function clock(minutes: number) {
  return new Date(Date.UTC(2000, 0, 1, 0, minutes)).toLocaleTimeString(undefined, {
    timeZone: "UTC",
    hour: "numeric",
    minute: "2-digit",
  });
}

/**
 * The given inputs in plain words. A blank one is left out, and so is any name this
 * does not know, which still appears in the full list.
 */
function describe(
  inputs: ModelInputs,
  reading: WeatherReading | undefined,
  flight: Flight | null,
): [label: string, value: string][] {
  const num = (name: string) => {
    const value = inputs[name];
    return typeof value === "number" ? value : null;
  };
  const show = (name: string, format: (value: number) => string) => {
    const value = num(name);
    return value === null ? null : format(value);
  };

  const carrier = inputs.carrier;
  const speed = num("weather_wind_speed_mps");
  const direction = num("weather_wind_dir_deg");
  const wind =
    speed === null
      ? null
      : speed === 0
        ? "Calm"
        : `${mph(speed)}${direction === null ? "" : ` from ${direction}°`}`;

  const rows: [string, string | null][] = [
    ["Route", flight && `${flight.origin} → ${flight.destination}`],
    ["Departure", flight && formatDfwTime(flight.scheduledDeparture, { minute: "2-digit" })],
    [
      "Arrival",
      show("scheduled_arrival_minutes_since_midnight", (v) => `${clock(v)} local time`),
    ],
    ["Operated by", typeof carrier === "string" ? (AIRLINES[carrier] ?? carrier) : null],
    ["Distance", show("distance_miles", (v) => `${v.toLocaleString()} miles`)],
    [
      reading?.kind === "current" ? "Weather now" : "Weather forecast",
      reading?.conditionText || null,
    ],
    ["Temperature", show("weather_temp_c", fahrenheit)],
    ["Dew point", show("weather_dewpoint_c", fahrenheit)],
    ["Wind", wind],
    ["Gusts", show("weather_wind_gust_mps", mph)],
    [
      "Precipitation",
      show("weather_precip_rate_mm_per_h", (v) =>
        v === 0 ? "None" : `${(v / 25.4).toFixed(2)} in/hr`,
      ),
    ],
    ["Airline’s departures that hour", show("sched_departures_same_hour_carrier", String)],
    ["All departures that day", show("sched_departures_same_day", (v) => v.toLocaleString())],
  ];
  return rows.filter((row): row is [string, string] => row[1] !== null);
}

export function GivenInputs({
  inputs,
  reading,
  flight,
}: {
  inputs: ModelInputs;
  reading: WeatherReading | undefined;
  flight: Flight | null;
}) {
  return (
    <div className="min-w-0">
      <h3 className="text-sm font-semibold">Inputs used</h3>
      <Rows rows={describe(inputs, reading, flight)} />
    </div>
  );
}

/** Every input by the model's own name, so a new model needs no change here. */
export function ModelInputList({
  inputs,
  className = "",
}: {
  inputs: ModelInputs;
  className?: string;
}) {
  return (
    <Rows
      className={className}
      rows={Object.entries(inputs).map(([name, value]) => [name, formatValue(value)])}
    />
  );
}

function Rows({
  rows,
  className = "",
}: {
  rows: [label: string, value: string][];
  className?: string;
}) {
  return (
    <dl className={`mt-2 text-sm ${className}`}>
      {rows.map(([label, value]) => (
        <div
          key={label}
          className="flex items-baseline justify-between gap-4 border-b border-border-hairline py-1.5"
        >
          <dt className="min-w-0 break-words text-ink-secondary">{label}</dt>
          <dd className="text-right tabular-nums">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function formatValue(value: ModelInputs[string]) {
  if (value === null) return "Not available";
  return typeof value === "number" && !Number.isInteger(value) ? value.toFixed(2) : String(value);
}
