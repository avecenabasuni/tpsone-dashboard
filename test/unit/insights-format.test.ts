import { describe, expect, it } from "vitest";
import { formatCompactMoney, quarterOfMonth } from "../../src/lib/insights";

describe("helper insight dashboard", () => {
  it("kuartal mengikuti bulan laporan, ALL = hari ini", () => {
    expect(quarterOfMonth("2026-12", "2026-03-01")).toEqual({
      year: 2026,
      quarter: 4,
    });
    expect(quarterOfMonth("2026-01", "2026-12-17")).toEqual({
      year: 2026,
      quarter: 1,
    });
    expect(quarterOfMonth("ALL", "2027-05-02")).toEqual({
      year: 2027,
      quarter: 2,
    });
  });

  it("uang ringkas per mata uang", () => {
    expect(formatCompactMoney(1_250_000_000, "IDR")).toMatch(/^Rp 1,3\sM$/);
    expect(formatCompactMoney(85_000, "USD")).toMatch(/^US\$85\srb$/);
  });
});
