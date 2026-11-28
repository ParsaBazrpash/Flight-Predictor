/**
 * Risk severity bands.
 *
 * Defined once so every surface — result card, history table, future assistant
 * output — agrees on what "high risk" means. Do not inline thresholds in
 * components.
 *
 * NOTE: these cutoffs are placeholders. Neither baseline document specifies
 * severity bands, and the PMP requires accuracy targets to be agreed with the
 * sponsor. Confirm these with RTX before the Architecture Documentation.
 */

export type RiskLevel = "low" | "moderate" | "elevated" | "high";

export interface RiskBand {
  level: RiskLevel;
  /** Shown beside the color — severity is never conveyed by color alone. */
  label: string;
  /** CSS custom property holding this level's color. */
  cssVar: `--risk-${RiskLevel}`;
}

const BANDS: Record<RiskLevel, RiskBand> = {
  low: { level: "low", label: "Low", cssVar: "--risk-low" },
  moderate: { level: "moderate", label: "Moderate", cssVar: "--risk-moderate" },
  elevated: { level: "elevated", label: "Elevated", cssVar: "--risk-elevated" },
  high: { level: "high", label: "High", cssVar: "--risk-high" },
};

/**
 * Maps a probability in [0,1] to a severity band. Bands are read from the whole
 * percentage shown beside them, so a 39.9% shown as "40%" is never labelled
 * differently from another "40%".
 */
export function riskBand(probability: number): RiskBand {
  probability = Math.round(probability * 100) / 100;
  if (probability < 0.2) return BANDS.low;
  if (probability < 0.4) return BANDS.moderate;
  if (probability < 0.65) return BANDS.elevated;
  return BANDS.high;
}

/** Formats a probability as a whole percentage. */
export function formatPercent(probability: number): string {
  return `${Math.round(probability * 100)}%`;
}
