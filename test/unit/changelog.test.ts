import { describe, expect, it } from "vitest";
import { CHANGELOG } from "../../shared/changelog";
import { APP_VERSION } from "../../shared/version";

describe("CHANGELOG", () => {
  it("entri teratas sama dengan versi di package.json", () => {
    expect(CHANGELOG[0]?.version).toBe(APP_VERSION);
  });

  it("tidak ada versi ganda", () => {
    const versions = CHANGELOG.map((entry) => entry.version);
    expect(new Set(versions).size).toBe(versions.length);
  });

  it("tanggal berformat YYYY-MM-DD dan tidak naik dari atas ke bawah", () => {
    for (const entry of CHANGELOG) {
      expect(entry.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    }
    for (let i = 0; i + 1 < CHANGELOG.length; i++) {
      const current = CHANGELOG[i];
      const next = CHANGELOG[i + 1];
      expect(current && next && current.date >= next.date).toBe(true);
    }
  });

  it("setiap entri punya minimal satu perubahan", () => {
    for (const entry of CHANGELOG) {
      expect(entry.changes.length).toBeGreaterThanOrEqual(1);
    }
  });

  it("highlight, jika ada, berupa teks tidak kosong", () => {
    for (const entry of CHANGELOG) {
      if (entry.highlight !== undefined) {
        expect(entry.highlight.trim().length).toBeGreaterThan(0);
      }
    }
  });
});
