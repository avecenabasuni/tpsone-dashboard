import { describe, expect, it } from "vitest";
import {
  CHANGELOG,
  type ChangelogEntry,
  changelogBadgeVisible,
} from "../../shared/changelog";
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

  it("setiap entri punya minimal satu kelompok, dan setiap kelompok berjudul dengan minimal satu poin", () => {
    for (const entry of CHANGELOG) {
      expect(entry.sections.length).toBeGreaterThanOrEqual(1);
      for (const section of entry.sections) {
        expect(section.title.trim().length).toBeGreaterThan(0);
        expect(section.items.length).toBeGreaterThanOrEqual(1);
        for (const item of section.items) {
          expect(item.trim().length).toBeGreaterThan(0);
        }
      }
    }
  });

  it("judul kelompok tidak ganda dalam satu entri", () => {
    for (const entry of CHANGELOG) {
      const titles = entry.sections.map((section) => section.title);
      expect(new Set(titles).size).toBe(titles.length);
    }
  });

  it("highlight, jika ada, punya label dan judul tidak kosong", () => {
    for (const entry of CHANGELOG) {
      if (entry.highlight !== undefined) {
        expect(entry.highlight.label.trim().length).toBeGreaterThan(0);
        expect(entry.highlight.title.trim().length).toBeGreaterThan(0);
      }
    }
  });
});

describe("changelogBadgeVisible", () => {
  const entry = (
    version: string,
    date: string,
    highlight: boolean,
  ): ChangelogEntry => ({
    version,
    date,
    sections: [{ title: "Perbaikan", items: ["x"] }],
    ...(highlight ? { highlight: { label: "Baru", title: "x" } } : {}),
  });
  const entries = [entry("1.4.0", "2026-11-30", true)];

  it("tampil dari hari rilis sampai hari ke-9", () => {
    expect(changelogBadgeVisible("2026-11-30", entries)).toBe(true);
    expect(changelogBadgeVisible("2026-12-02", entries)).toBe(true);
    expect(changelogBadgeVisible("2026-12-09", entries)).toBe(true);
  });

  it("hilang mulai hari ke-10, dan tidak tampil sebelum tanggal rilis", () => {
    expect(changelogBadgeVisible("2026-12-10", entries)).toBe(false);
    expect(changelogBadgeVisible("2027-01-15", entries)).toBe(false);
    expect(changelogBadgeVisible("2026-11-29", entries)).toBe(false);
  });

  it("patch tanpa highlight tidak memunculkan atau memperpendek badge", () => {
    const withPatch = [entry("1.4.1", "2026-12-02", false), ...entries];
    expect(changelogBadgeVisible("2026-12-05", withPatch)).toBe(true);
    expect(changelogBadgeVisible("2026-12-10", withPatch)).toBe(false);
    expect(
      changelogBadgeVisible("2026-12-02", [
        entry("1.4.1", "2026-12-02", false),
      ]),
    ).toBe(false);
  });
});
