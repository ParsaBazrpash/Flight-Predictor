import { describe, expect, it } from "vitest";
import { formatDfwTime } from "@/lib/format";

describe("formatDfwTime", () => {
  it("shows the clock at Dallas, including in winter", () => {
    const shown = formatDfwTime("2026-01-15T18:00:00.000Z");
    expect(shown).toMatch(/Jan/);
    expect(shown).toMatch(/15/);
    expect(shown).toMatch(/12/);
    expect(shown).toMatch(/CST/);
  });

  it("accepts extra format options", () => {
    const shown = formatDfwTime("2026-01-15T18:07:00.000Z", {
      minute: "2-digit",
      timeZoneName: undefined,
    });
    expect(shown).toMatch(/07/);
    expect(shown).not.toMatch(/CST/);
  });
});
