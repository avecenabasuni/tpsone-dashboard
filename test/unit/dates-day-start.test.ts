import { describe, expect, it } from "vitest";
import { addDays, jakartaDayStartMs, todayJakarta } from "../../shared/dates";

describe("jakartaDayStartMs", () => {
  it("00:00 Jakarta = 17:00 UTC hari sebelumnya", () => {
    expect(jakartaDayStartMs("2026-06-01")).toBe(
      Date.parse("2026-05-31T17:00:00Z"),
    );
  });

  it("batas hari konsisten dengan todayJakarta", () => {
    const start = jakartaDayStartMs("2026-06-01");
    expect(todayJakarta(start - 1)).toBe("2026-05-31");
    expect(todayJakarta(start)).toBe("2026-06-01");
    expect(jakartaDayStartMs(addDays("2026-06-01", 1)) - start).toBe(
      24 * 60 * 60 * 1000,
    );
  });
});
