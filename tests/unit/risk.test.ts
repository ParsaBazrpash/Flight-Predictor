import { describe, expect, it } from "vitest";
import { formatPercent, riskBand } from "@/lib/risk";

describe("riskBand", () => {
  it("uses the percentage a person would read, then the band thresholds", () => {
    expect(riskBand(0).level).toBe("low");
    expect(riskBand(0.194)).toMatchObject({ level: "low", label: "Low", cssVar: "--risk-low" });
    // 19.5% and 19.9% both display as 20%, which is Moderate.
    expect(formatPercent(0.195)).toBe("20%");
    expect(riskBand(0.195).level).toBe("moderate");
    expect(riskBand(0.199).level).toBe("moderate");
    expect(riskBand(0.2).level).toBe("moderate");
    expect(riskBand(0.399).level).toBe("elevated");
    expect(riskBand(0.4)).toMatchObject({ level: "elevated", label: "Elevated" });
    expect(riskBand(0.644)).toMatchObject({ level: "elevated", label: "Elevated" });
    expect(formatPercent(0.645)).toBe("65%");
    expect(riskBand(0.645)).toMatchObject({ level: "high", label: "High", cssVar: "--risk-high" });
    expect(riskBand(0.65).level).toBe("high");
    expect(riskBand(1).level).toBe("high");
  });
});

describe("formatPercent", () => {
  it("renders a whole percentage", () => {
    expect(formatPercent(0)).toBe("0%");
    expect(formatPercent(0.126)).toBe("13%");
    expect(formatPercent(1)).toBe("100%");
  });
});
