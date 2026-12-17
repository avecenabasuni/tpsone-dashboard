import { describe, expect, it } from "vitest";
import {
  TARGET_AMOUNT_MAX,
  targetUpsertSchema,
} from "../../shared/schemas/targets";
import {
  parseTargetAmount,
  parseTargetTable,
} from "../../shared/target-import";
import { quarterIn } from "../../worker/services/insights";
import { productKeyOf } from "../../worker/services/targets";

const HEADER = ["Produk", "Mata uang", "Q1", "Q2", "Q3", "Q4"];

describe("parseTargetAmount", () => {
  it("menerima angka polos, titik, koma, dan awalan mata uang", () => {
    expect(parseTargetAmount(1250000000)).toBe(1250000000);
    expect(parseTargetAmount("1250000000")).toBe(1250000000);
    expect(parseTargetAmount("1.250.000.000")).toBe(1250000000);
    expect(parseTargetAmount("1,250,000,000")).toBe(1250000000);
    expect(parseTargetAmount("Rp 1.250.000.000")).toBe(1250000000);
    expect(parseTargetAmount("rp1.250.000.000")).toBe(1250000000);
    expect(parseTargetAmount("USD 5,000")).toBe(5000);
    expect(parseTargetAmount("$ 5.000")).toBe(5000);
  });

  it("sel kosong dibaca 0, angka desimal dibulatkan", () => {
    expect(parseTargetAmount("")).toBe(0);
    expect(parseTargetAmount(null)).toBe(0);
    expect(parseTargetAmount(undefined)).toBe(0);
    expect(parseTargetAmount(1.6)).toBe(2);
  });

  it("menolak negatif, bukan angka, dan format ribuan salah", () => {
    expect(parseTargetAmount(-1)).toBeNull();
    expect(parseTargetAmount(Number.NaN)).toBeNull();
    expect(parseTargetAmount("-5")).toBeNull();
    expect(parseTargetAmount("abc")).toBeNull();
    expect(parseTargetAmount("12.34")).toBeNull();
    expect(parseTargetAmount("1.5")).toBeNull();
  });
});

describe("parseTargetTable", () => {
  it("membaca baris valid dan default mata uang IDR", () => {
    const result = parseTargetTable([
      HEADER,
      ["Fortinet", "USD", 1, "2.000", "Rp 3.000", ""],
      ["Veeam", "", 10, 20, 30, 40],
    ]);
    expect(result.errors).toEqual([]);
    expect(result.rows).toEqual([
      {
        line: 1,
        product_name: "Fortinet",
        currency: "USD",
        q1: 1,
        q2: 2000,
        q3: 3000,
        q4: 0,
      },
      {
        line: 2,
        product_name: "Veeam",
        currency: "IDR",
        q1: 10,
        q2: 20,
        q3: 30,
        q4: 40,
      },
    ]);
  });

  it("header tidak peka huruf besar/kecil dan urutan kolom bebas", () => {
    const result = parseTargetTable([
      ["q4", "Q3", "q2", "Q1", "MATA UANG", "produk", "Catatan"],
      [4, 3, 2, 1, "usd", " Palo Alto ", "x"],
    ]);
    expect(result.errors).toEqual([]);
    expect(result.rows[0]).toMatchObject({
      product_name: "Palo Alto",
      currency: "USD",
      q1: 1,
      q2: 2,
      q3: 3,
      q4: 4,
    });
  });

  it("kolom wajib hilang menghasilkan satu error baris 0", () => {
    const result = parseTargetTable([
      ["Produk", "Q1"],
      ["A", 1],
    ]);
    expect(result.rows).toEqual([]);
    expect(result.errors).toHaveLength(1);
    expect(result.errors[0]?.line).toBe(0);
    expect(result.errors[0]?.message).toContain("Mata uang");
    expect(result.errors[0]?.message).toContain("Q4");
  });

  it("tabel kosong dianggap kolom tidak ada", () => {
    expect(parseTargetTable([]).errors[0]?.line).toBe(0);
  });

  it("melewati baris kosong tetapi tetap menghitung nomor baris", () => {
    const result = parseTargetTable([
      HEADER,
      ["", "", "", "", "", ""],
      [],
      ["Veeam", "IDR", 1, 1, 1, 1],
    ]);
    expect(result.errors).toEqual([]);
    expect(result.rows.map((r) => r.line)).toEqual([3]);
  });

  it("melaporkan produk kosong, mata uang salah, dan angka buruk per baris", () => {
    const result = parseTargetTable([
      HEADER,
      ["", "IDR", 1, 2, 3, 4],
      ["A", "EUR", 1, 2, 3, 4],
      ["B", "IDR", -1, 2, 3, 4],
      ["C", "IDR", "abc", 2, 3, 4],
      ["D", "IDR", "1.000.000.000.000.001", 0, 0, 0],
      ["E", "IDR", 1, 2, 3, 4],
    ]);
    expect(result.rows.map((r) => r.product_name)).toEqual(["E"]);
    expect(result.errors.map((e) => e.line)).toEqual([1, 2, 3, 4, 5]);
    expect(result.errors[0]?.message).toBe("Produk kosong.");
    expect(result.errors[1]?.message).toBe("Mata uang harus IDR atau USD.");
    expect(result.errors[2]?.message).toContain("angka positif");
  });
});

describe("quarterIn", () => {
  it("memetakan bulan ke kuartal bila tahun cocok", () => {
    expect(quarterIn("2031-01-01", 2031)).toBe(1);
    expect(quarterIn("2031-03-31", 2031)).toBe(1);
    expect(quarterIn("2031-04", 2031)).toBe(2);
    expect(quarterIn("2031-06-30", 2031)).toBe(2);
    expect(quarterIn("2031-07-01", 2031)).toBe(3);
    expect(quarterIn("2031-10", 2031)).toBe(4);
    expect(quarterIn("2031-12-31", 2031)).toBe(4);
  });

  it("null untuk tahun beda, kosong, atau format salah", () => {
    expect(quarterIn("2030-05-10", 2031)).toBeNull();
    expect(quarterIn(null, 2031)).toBeNull();
    expect(quarterIn("", 2031)).toBeNull();
    expect(quarterIn("Mei 2031", 2031)).toBeNull();
    expect(quarterIn("31-05-2031", 2031)).toBeNull();
  });
});

describe("productKeyOf", () => {
  it("huruf kecil, trim, dan spasi dirapikan", () => {
    expect(productKeyOf("  Palo   Alto \t Networks ")).toBe(
      "palo alto networks",
    );
    expect(productKeyOf("FORTINET")).toBe(productKeyOf("fortinet "));
    expect(productKeyOf("")).toBe("");
  });
});

describe("targetUpsertSchema", () => {
  const valid = {
    product_name: "  Fortinet ",
    year: 2031,
    currency: "IDR",
    q1: 0,
    q2: 100,
    q3: 200,
    q4: TARGET_AMOUNT_MAX,
  };

  it("menerima input valid, men-trim nama, dan men-coerce tahun", () => {
    const parsed = targetUpsertSchema.safeParse({ ...valid, year: "2031" });
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.product_name).toBe("Fortinet");
      expect(parsed.data.year).toBe(2031);
    }
  });

  it("batas tahun 2020..2100", () => {
    expect(targetUpsertSchema.safeParse({ ...valid, year: 2020 }).success).toBe(
      true,
    );
    expect(targetUpsertSchema.safeParse({ ...valid, year: 2100 }).success).toBe(
      true,
    );
    expect(targetUpsertSchema.safeParse({ ...valid, year: 2019 }).success).toBe(
      false,
    );
    expect(targetUpsertSchema.safeParse({ ...valid, year: 2101 }).success).toBe(
      false,
    );
    expect(
      targetUpsertSchema.safeParse({ ...valid, year: 2031.5 }).success,
    ).toBe(false);
  });

  it("menolak nominal negatif, desimal, terlalu besar, atau bukan angka", () => {
    for (const bad of [-1, 1.5, TARGET_AMOUNT_MAX + 1, "10"]) {
      expect(targetUpsertSchema.safeParse({ ...valid, q1: bad }).success).toBe(
        false,
      );
    }
  });

  it("menolak mata uang di luar IDR/USD dan nama bermasalah", () => {
    expect(
      targetUpsertSchema.safeParse({ ...valid, currency: "EUR" }).success,
    ).toBe(false);
    expect(
      targetUpsertSchema.safeParse({ ...valid, product_name: "   " }).success,
    ).toBe(false);
    expect(
      targetUpsertSchema.safeParse({ ...valid, product_name: "a".repeat(81) })
        .success,
    ).toBe(false);
    expect(
      targetUpsertSchema.safeParse({ ...valid, product_name: "a".repeat(80) })
        .success,
    ).toBe(true);
    expect(
      targetUpsertSchema.safeParse({ ...valid, product_name: "A\u0000B" })
        .success,
    ).toBe(false);
  });
});
