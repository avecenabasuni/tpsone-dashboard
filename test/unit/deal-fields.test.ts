import { describe, expect, it } from "vitest";
import {
  formatTargetClose,
  parseDealType,
  parseTargetClose,
  quarterMonthRange,
  targetCloseQuarter,
} from "../../shared/deal-fields";
import { csvCell, EXPORT_HEADERS, toCsv } from "../../shared/project-export";
import { columnForHeader } from "../../shared/project-import";

describe("target close", () => {
  it("diformat seperti sheet PS", () => {
    expect(formatTargetClose("2026-12")).toBe("DEC-Q4-FY26");
    expect(formatTargetClose("2026-03")).toBe("MAR-Q1-FY26");
    expect(formatTargetClose("2027-07")).toBe("JUL-Q3-FY27");
    expect(formatTargetClose("bukan bulan")).toBe("bukan bulan");
  });

  it("kuartal dan rentang bulannya", () => {
    expect(targetCloseQuarter("2026-10")).toBe("2026-Q4");
    expect(targetCloseQuarter("2026-13")).toBeNull();
    expect(quarterMonthRange("2026-Q4")).toEqual({
      from: "2026-10",
      to: "2026-12",
    });
    expect(quarterMonthRange("2026-Q1")).toEqual({
      from: "2026-01",
      to: "2026-03",
    });
    expect(quarterMonthRange("2026-Q5")).toBeNull();
  });

  it("membaca format sheet PS, ISO, nama bulan, dan tanggal Excel", () => {
    expect(parseTargetClose("DEC-Q4-FY26")).toBe("2026-12");
    expect(parseTargetClose("MAR-Q1FY26")).toBe("2026-03");
    expect(parseTargetClose("aug-q3fy26")).toBe("2026-08");
    expect(parseTargetClose("2026-11")).toBe("2026-11");
    expect(parseTargetClose("2026-11-28")).toBe("2026-11");
    expect(parseTargetClose("Dec 2026")).toBe("2026-12");
    expect(parseTargetClose("December 2026")).toBe("2026-12");
    expect(parseTargetClose(new Date(Date.UTC(2026, 8, 30)))).toBe("2026-09");
    expect(parseTargetClose("")).toBeNull();
    expect(parseTargetClose(null)).toBeNull();
    expect(parseTargetClose("Q5 2026")).toBeUndefined();
    expect(parseTargetClose("XYZ-Q1-FY26")).toBeUndefined();
  });

  it("format lalu baca kembali menghasilkan bulan yang sama", () => {
    for (const month of ["2026-01", "2026-06", "2026-12", "2030-09"]) {
      expect(parseTargetClose(formatTargetClose(month))).toBe(month);
    }
  });
});

describe("jenis deal", () => {
  it("menerima New/Renewal dan padanan Indonesia", () => {
    expect(parseDealType("New")).toBe("new");
    expect(parseDealType(" renewal ")).toBe("renewal");
    expect(parseDealType("Baru")).toBe("new");
    expect(parseDealType("Perpanjangan")).toBe("renewal");
    expect(parseDealType("")).toBeNull();
    expect(parseDealType("Upsell")).toBeUndefined();
  });
});

describe("judul kolom sheet PS dikenali saat import", () => {
  it("alias New/Renewal, Target Close Date, Disty", () => {
    expect(columnForHeader("New/Renewal")).toBe("deal_type");
    expect(columnForHeader("target close date")).toBe("target_close");
    expect(columnForHeader("Disty")).toBe("distributor");
    expect(columnForHeader("Deal Reg")).toBe("deal_reg");
    expect(columnForHeader("Jenis deal")).toBe("deal_type");
  });
});

describe("export funnel", () => {
  it("kolom depan mengikuti sheet PS", () => {
    expect(EXPORT_HEADERS.slice(0, 12)).toEqual([
      "Customer Name",
      "AM",
      "Sales Division",
      "Sales Name",
      "New/Renewal",
      "Target Close Date",
      "Value (IDR)",
      "Value (USD)",
      "Deal Reg",
      "Disty",
      "Opt Status",
      "Status Update",
    ]);
  });

  it("sel CSV aman dari formula dan di-quote bila perlu", () => {
    expect(csvCell("=HYPERLINK(1)")).toBe("'=HYPERLINK(1)");
    expect(csvCell("-5")).toBe("'-5");
    expect(csvCell(-5)).toBe("-5");
    expect(csvCell('PT "A", Tbk')).toBe('"PT ""A"", Tbk"');
    expect(csvCell(null)).toBe("");
  });

  it("CSV kosong tetap berisi judul kolom dan BOM", () => {
    const csv = toCsv([]);
    expect(csv.startsWith("﻿Customer Name,AM,")).toBe(true);
    expect(csv.endsWith("\r\n")).toBe(true);
  });
});
