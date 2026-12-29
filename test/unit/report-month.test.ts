import { describe, expect, it } from "vitest";
import {
  ALL_MONTHS,
  currentMonth,
  monthLabel,
  monthToRestore,
  oldestMonth,
  rememberMonth,
  reportLoadingText,
  shiftMonth,
} from "../../src/lib/report-month";

describe("report-month", () => {
  it("menjelaskan periode data yang terlihat dan periode yang dimuat", () => {
    expect(monthLabel(ALL_MONTHS)).toBe("Semua periode");
    expect(reportLoadingText("2026-12", ALL_MONTHS)).toBe(
      "Data untuk Desember 2026 masih ditampilkan. Memuat laporan untuk semua periode…",
    );
    expect(reportLoadingText(ALL_MONTHS, "2027-01")).toBe(
      "Data untuk semua periode masih ditampilkan. Memuat laporan untuk Januari 2027…",
    );
  });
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

describe("rememberMonth / monthToRestore", () => {
  it("memulihkan bulan terakhir per halaman, kecuali bulan berjalan", () => {
    expect(monthToRestore("test-a")).toBeUndefined();
    rememberMonth("test-a", "2026-01");
    expect(monthToRestore("test-a")).toBe("2026-01");
    expect(monthToRestore("test-b")).toBeUndefined();
    rememberMonth("test-a", ALL_MONTHS);
    expect(monthToRestore("test-a")).toBe(ALL_MONTHS);
    rememberMonth("test-a", currentMonth());
    expect(monthToRestore("test-a")).toBeUndefined();
  });
});
