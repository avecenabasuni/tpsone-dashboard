import { describe, expect, it } from "vitest";
import {
  currentMonth,
  oldestMonth,
  shiftMonth,
} from "../../src/lib/report-month";

describe("report-month", () => {
  it("shiftMonth melewati batas tahun", () => {
    expect(shiftMonth("2026-01", -1)).toBe("2025-12");
    expect(shiftMonth("2026-11", 1)).toBe("2026-12");
    expect(shiftMonth("2026-12", 1)).toBe("2027-01");
  });

  it("currentMonth berformat YYYY-MM", () => {
    expect(currentMonth()).toMatch(/^\d{4}-(0[1-9]|1[0-2])$/);
  });

  it("oldestMonth = bulan berjalan digeser -24", () => {
    expect(oldestMonth()).toBe(shiftMonth(currentMonth(), -24));
    expect(shiftMonth(oldestMonth(), 24)).toBe(currentMonth());
  });
});
