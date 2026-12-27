import { describe, expect, it } from "vitest";
import { displayDate, parseDate } from "../../src/components/ui/date-input";

describe("date input conversion", () => {
  it("displays ISO dates in day-first order", () => {
    expect(displayDate("2026-12-27")).toBe("27/12/2026");
    expect(displayDate("")).toBe("");
  });
  it("converts complete valid dates back to ISO", () => {
    expect(parseDate("29/02/2024")).toBe("2024-02-29");
    expect(parseDate("01/01/0001")).toBe("0001-01-01");
  });
  it("rejects partial and impossible dates", () => {
    for (const value of [
      "29/02/2025",
      "31/04/2026",
      "00/01/2026",
      "01/13/2026",
      "1/1/2026",
      "01/01/0000",
    ]) {
      expect(parseDate(value)).toBeNull();
    }
  });
});
