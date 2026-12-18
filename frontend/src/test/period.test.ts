import { describe, expect, it } from "vitest";
import { conversationLabel, isFullMonth, longRange, periodName, presetRange, reportPeriod, shortRange } from "../lib/period";

const day = (y: number, m: number, d: number) => new Date(y, m - 1, d, 12);

describe("report periods", () => {
  it("computes the presets, also across a year change and with 31-day months", () => {
    expect(presetRange("previous", day(2026, 12, 10))).toEqual({ start: "2026-11-01", end: "2026-11-30" });
    expect(presetRange("previous", day(2027, 1, 31))).toEqual({ start: "2026-12-01", end: "2026-12-31" });
    expect(presetRange("previous", day(2028, 3, 31))).toEqual({ start: "2028-02-01", end: "2028-02-29" });
    expect(presetRange("current", day(2026, 12, 10))).toEqual({ start: "2026-12-01", end: "2026-12-10" });
    expect(presetRange("week", day(2027, 1, 3))).toEqual({ start: "2026-12-28", end: "2027-01-03" });
  });

  it("reads like a person would write it", () => {
    const month = { start: "2026-11-01", end: "2026-11-30" };
    expect(isFullMonth(month)).toBe(true);
    expect(periodName(month)).toBe("Noviembre 2026");
    expect(shortRange(month)).toBe("1–30 nov 2026");
    expect(longRange(month)).toBe("1 al 30 de noviembre de 2026");
    const across = { start: "2026-12-28", end: "2027-01-03" };
    expect(periodName(across)).toBe("28 dic 2026 – 3 ene 2027");
    expect(longRange(across)).toBe("28 de diciembre de 2026 al 3 de enero de 2027");
  });

  it("finds the period in the title the backend writes, and admits when it is not there", () => {
    expect(reportPeriod("Informe Correspondiente al período de julio de 2026.")).toEqual({ start: "2026-07-01", end: "2026-07-31" });
    expect(reportPeriod("Informe Correspondiente al período del 01 de julio de 2026 al 15 de julio de 2026.")).toEqual({
      start: "2026-07-01",
      end: "2026-07-15",
    });
    expect(reportPeriod("Informe de Gestión CSOC")).toBeNull();
    expect(reportPeriod(null)).toBeNull();
  });

  it("splits a form conversation into company and period; leaves any other title alone", () => {
    expect(conversationLabel("Informe — ACME Corp — 2026-11-01 a 2026-11-30")).toEqual({ name: "ACME Corp", detail: "Noviembre 2026" });
    expect(conversationLabel("Mi análisis")).toEqual({ name: "Mi análisis", detail: null });
    expect(conversationLabel(null)).toEqual({ name: "Conversación sin título", detail: null });
  });
});
