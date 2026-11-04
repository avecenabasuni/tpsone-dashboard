import { describe, expect, it } from "vitest";
import { addDays } from "../../shared/dates";
import { expiryStatus } from "../../shared/expiry";

const TODAY = "2026-11-04";

describe("expiryStatus", () => {
  it("expiry kosong tidak punya status", () => {
    expect(expiryStatus(null, TODAY)).toBeNull();
  });

  it("expiry sebelum hari ini adalah expired", () => {
    expect(expiryStatus(addDays(TODAY, -1), TODAY)).toBe("expired");
  });

  it("expiry hari ini adalah segera expired", () => {
    expect(expiryStatus(TODAY, TODAY)).toBe("expiring");
  });

  it("batas 90 hari ke depan masih segera expired", () => {
    expect(expiryStatus(addDays(TODAY, 90), TODAY)).toBe("expiring");
  });

  it("lebih dari 90 hari ke depan berlaku", () => {
    expect(expiryStatus(addDays(TODAY, 91), TODAY)).toBe("valid");
  });
});
