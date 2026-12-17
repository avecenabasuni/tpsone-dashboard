import { describe, expect, it } from "vitest";
import { nextSearchQuery } from "../../src/lib/search-sync";

describe("nextSearchQuery (kotak cari Funnel → URL)", () => {
  it("tidak menavigasi bila isi kotak sama dengan URL", () => {
    // Regresi: efek yang jalan ulang saat pindah menu dulu menavigasi balik ke
    // /funnel walau pencarian tidak berubah.
    expect(nextSearchQuery("", undefined)).toBeNull();
    expect(nextSearchQuery("PT QA", "PT QA")).toBeNull();
    expect(nextSearchQuery("  PT QA  ", "PT QA")).toBeNull();
  });

  it("menulis q saat isi kotak berubah", () => {
    expect(nextSearchQuery("Bank", undefined)).toEqual({ q: "Bank" });
    expect(nextSearchQuery("Bank BRI", "Bank")).toEqual({ q: "Bank BRI" });
  });

  it("menghapus q saat kotak dikosongkan", () => {
    expect(nextSearchQuery("", "Bank")).toEqual({ q: undefined });
    expect(nextSearchQuery("   ", "Bank")).toEqual({ q: undefined });
  });
});
