import { describe, expect, it } from "vitest";
import { formatUsd } from "../../shared/format";

describe("formatUsd", () => {
  it("dolar penuh dengan pemisah ribuan id-ID tanpa desimal", () => {
    expect(formatUsd(25_000)).toBe("US$25.000");
    expect(formatUsd(1_570_719)).toBe("US$1.570.719");
    expect(formatUsd(0)).toBe("US$0");
  });
});
