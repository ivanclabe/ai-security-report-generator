import { describe, expect, it } from "vitest";
import { formatCost, formatRate } from "../lib/format";

const rate = { cop_per_usd: 3459.43, date: "2026-12-18" };

describe("costs", () => {
  it("shows pesos at the official rate, and dollars when there is none", () => {
    expect(formatCost(0.0423, rate)).toBe("$ 146 COP");
    expect(formatCost(1.5, rate)).toBe("$ 5.189 COP");
    expect(formatCost(0.001, rate)).toBe("$ 3,5 COP");
    expect(formatCost(0.0423, null)).toBe("US$ 0,0423");
    expect(formatCost(null, rate)).toBe("—");
    expect(formatRate(rate)).toBe("TRM del 18 dic 2026: $ 3.459,43");
  });
});
