import { describe, expect, it } from "vitest";
import { formatCompactMoney } from "../../src/lib/insights";

describe("helper insight dashboard", () => {
  it("uang ringkas per mata uang", () => {
    expect(formatCompactMoney(1_250_000_000, "IDR")).toMatch(/^Rp 1,3\sM$/);
    expect(formatCompactMoney(85_000, "USD")).toMatch(/^US\$85\srb$/);
  });
});
