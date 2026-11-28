/**
 * What the delay model needs to know about the day's schedule, defined the way it was
 * trained: BTS records, so domestic flights by reporting airlines, grouped by scheduled
 * DFW time. Cancelled flights count. Fed a domestic listing from the flight provider, the
 * one full day checked gave 886 against a same-weekday median of 885 in 2025; without
 * the filters, counts ran about 23% high.
 */
import type { Flight } from "./contracts";

/**
 * Keep in step with trainingVocabulary in the model card, which is written next to
 * the training script. Flight numbers carry the brand (AA for an Envoy flight), which
 * is what this filter wants: every regional operator here flies under one of these brands.
 */
const TRAINING_CARRIERS = new Set([
  "9E", "AA", "AS", "B6", "DL", "EV", "F9", "MQ", "NK", "OH", "OO", "QX", "UA", "YV", "YX",
]);

const DFW_TIME = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Chicago",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  hourCycle: "h23",
});

function dfwParts(time: string | number) {
  const parts = Object.fromEntries(
    DFW_TIME.formatToParts(new Date(time)).map((part) => [part.type, part.value]),
  );
  return { date: `${parts.year}-${parts.month}-${parts.day}`, hour: Number(parts.hour) };
}

/** Calendar date at DFW, YYYY-MM-DD. */
export const dfwDate = (time: string | number) => dfwParts(time).date;

export interface ScheduleCounts {
  departuresSameDay: number;
  /**
   * The model counts these per operating airline. Only the backend knows who operates
   * an AA number, so it gets the numbers rather than a count.
   */
  sameHourFlightNumbers: string[];
}

/** Reads `flights` (domestic DFW departures) sharing the local day and hour of `at`. */
export function scheduleCounts(flights: Flight[], at: string): ScheduleCounts {
  const target = dfwParts(at);
  const sameDay = flights
    .filter((flight) => TRAINING_CARRIERS.has(flight.flightNumber.slice(0, 2)))
    .map((flight) => ({ ...dfwParts(flight.scheduledDeparture), number: flight.flightNumber }))
    .filter(({ date }) => date === target.date);
  return {
    departuresSameDay: sameDay.length,
    sameHourFlightNumbers: sameDay
      .filter(({ hour }) => hour === target.hour)
      .map(({ number }) => number),
  };
}
