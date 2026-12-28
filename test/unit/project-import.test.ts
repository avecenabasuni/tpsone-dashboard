import { describe, expect, it } from "vitest";
import {
  columnForHeader,
  IMPORT_COLUMN_DEFS,
  IMPORT_EXAMPLES,
  parseBant,
  parseCurrency,
  parseDate,
  parseDealValue,
  parseFunnelStatus,
  parseList,
  parsePocResult,
  parseStages,
} from "../../shared/project-import";

describe("parser sel import", () => {
  it("judul kolom dicocokkan tanpa beda huruf dan spasi berlebih", () => {
    expect(columnForHeader("  email   PEMILIK ")).toBe("owner_email");
    expect(columnForHeader("Deal value")).toBe("deal_value");
    expect(columnForHeader("owner_email")).toBe("owner_email");
    expect(columnForHeader("Kolom aneh")).toBeNull();
  });

  it("daftar dipisah koma/titik koma/baris baru, duplikat dibuang", () => {
    expect(parseList("Fortinet; Veeam,\nFortinet , ")).toEqual([
      "Fortinet",
      "Veeam",
    ]);
  });

  it("deal value menerima format Rupiah dan ribuan, kosong = 0", () => {
    expect(parseDealValue("Rp 1.250.000.000")).toBe(1_250_000_000);
    expect(parseDealValue("1,250,000")).toBe(1_250_000);
    expect(parseDealValue("Rp 2.500.000,00")).toBe(2_500_000);
    expect(parseDealValue("")).toBe(0);
    expect(parseDealValue("-5")).toBeNull();
    expect(parseDealValue("abc")).toBeNull();
  });

  it("mata uang, BANT, dan hasil POC", () => {
    expect(parseCurrency("")).toBe("IDR");
    expect(parseCurrency("US$")).toBe("USD");
    expect(parseCurrency("EUR")).toBeNull();
    expect(parseBant("Ya")).toBe(25);
    expect(parseBant("25")).toBe(25);
    expect(parseBant("")).toBe(0);
    expect(parseBant("mungkin")).toBeNull();
    expect(parsePocResult("Gagal")).toBe("failed");
    expect(parsePocResult("")).toBeNull();
    expect(parsePocResult("lumayan")).toBeUndefined();
  });

  it("tanggal ISO, DD/MM/YYYY, nomor seri Excel; tanggal mustahil ditolak", () => {
    expect(parseDate("2026-11-03")).toBe("2026-11-03");
    expect(parseDate("3/11/2026")).toBe("2026-11-03");
    expect(parseDate("45963")).toBe("2025-11-02");
    expect(parseDate("")).toBeNull();
    expect(parseDate("31/02/2026")).toBeUndefined();
    expect(parseDate("besok")).toBeUndefined();
  });

  it("stage dari label atau kunci; yang tidak dikenal dilaporkan", () => {
    expect(parseStages("Presentation, demo_solution, POC, Rapat")).toEqual({
      stages: ["presentation", "demo_solution", "poc"],
      unknown: ["Rapat"],
    });
  });

  it("status funnel dari label atau kunci", () => {
    expect(parseFunnelStatus("In funnel")).toBe("in_funnel");
    expect(parseFunnelStatus("In Funnel")).toBe("in_funnel");
    expect(parseFunnelStatus("Above funnel")).toBe("above_funnel");
    expect(parseFunnelStatus("Above Funnel")).toBe("above_funnel");
    expect(parseFunnelStatus("commit")).toBe("commit");
    expect(parseFunnelStatus("")).toBeNull();
    expect(parseFunnelStatus("Hot")).toBeUndefined();
  });

  it("contoh template tiap divisi memakai kolom yang dikenal dan nilai yang valid", () => {
    for (const example of Object.values(IMPORT_EXAMPLES)) {
      for (const def of IMPORT_COLUMN_DEFS) {
        if (def.required) expect(example[def.key]).toBeTruthy();
      }
      expect(parseDealValue(example.deal_value)).not.toBeNull();
      expect(parseCurrency(example.deal_currency)).not.toBeNull();
      expect(parseStages(example.stages).unknown).toEqual([]);
      expect(parseFunnelStatus(example.funnel_status)).not.toBeUndefined();
    }
  });
});
