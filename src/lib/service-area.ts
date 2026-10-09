/**
 * Service area — which flights the application covers.
 *
 * Shared by the server (enforcement) and the UI (the fixed "From" field), so
 * the two can never disagree. Change it here and nowhere else.
 */
export const SERVICE_AREA = {
  originLabel: "Dallas",
  /** Departure airports. */
  origins: ["DFW", "DAL"],
  /**
   * Covering 50 states with country code US
   */
  destinationCountries: ["US"],
} as const;
