/** Display formatting shared by every surface that shows a prediction. */

/** A time on the clock at DFW, whatever zone the reader is in. */
export function formatDfwTime(iso: string, extra: Intl.DateTimeFormatOptions = {}) {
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
