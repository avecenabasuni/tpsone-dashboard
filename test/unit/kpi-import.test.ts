import { describe, expect, it } from "vitest";
import { MONTH_LABELS } from "../../shared/hoshin";
import {
  matchPerson,
  parseKpiFile,
  planKpiImport,
} from "../../shared/kpi-import";
import { kpiImportSchema } from "../../shared/schemas/kpi";
import type { KpiView } from "../../shared/types";

const HEADER = [
  "Kategori",
  "Nomor Objective",
  "Nama Objective",
  "Goal",
  "Nomor Strategy",
  "Nama Strategy",
  "PIC",
  "Measurement",
  "Satuan",
  "Target Tahunan",
  "Target s/d Bln 1",
  "Capaian s/d Bln 1",
  "% s/d Bln 1",
  ...MONTH_LABELS.flatMap((month) => [
    `${month} Target`,
    `${month} Capaian`,
    `${month} %`,
  ]),
];

type Row = {
  code?: unknown;
  parent?: string;
  title?: string;
  pic?: string;
  unit?: string;
  yearly?: unknown;
  month?: unknown;
  actual?: number;
};

function row({
  code = "X.1.1",
  parent = "X.1",
  title = "Kegiatan contoh",
  pic = "Robin Example",
  unit = "Post",
  month = 2.5,
  yearly = typeof month === "number" ? month * 12 : 0,
  actual = 0,
}: Row = {}): unknown[] {
  return [
    "Customer",
    parent,
    "Objective contoh",
    "-",
    code,
    title,
    pic,
    "Baris satu  \r\n\r\n Baris   dua",
    unit,
    yearly,
    null,
    null,
    null,
    ...MONTH_LABELS.flatMap(() => [month, actual, 0]),
  ];
}

const parse = (rows: unknown[][], sheet = "Rencana 2027") =>
  parseKpiFile("contoh.xlsx", [
    { name: "Catatan", rows: [["bukan tabel"]] },
    { name: sheet, rows: [["Judul"], HEADER, ...rows] },
  ]);

describe("parseKpiFile", () => {
  it("membaca target per bulan, induk, dan merapikan teks", () => {
    const file = parse([row(), [], row({ code: "X.1.2", parent: "-" })]);
    expect(file.year).toBe(2027);
    expect(file.errors).toEqual([]);
    expect(file.rows).toHaveLength(2);
    expect(file.rows[0]).toEqual({
      code: "X.1.1",
      parent_code: "X.1",
      category: "Customer",
      objective: "Objective contoh",
      goal: "",
      title: "Kegiatan contoh",
      measurement: "Baris satu\nBaris dua",
      unit: "Post",
      pic_name: "Robin Example",
      months: Array.from({ length: 12 }, () => 2.5),
      actuals: null,
    });
    expect(file.rows[1]?.parent_code).toBeNull();
    expect(
      kpiImportSchema.safeParse({
        tenant_id: "mkt",
        year: 2027,
        people: [{ name: "Robin Example", personnel_id: null }],
        rows: file.rows,
      }).success,
    ).toBe(true);
  });

  it("tahun dari nama file bila sheet tidak menulisnya", () => {
    const sheets = [{ name: "Sheet1", rows: [HEADER, row()] }];
    expect(parseKpiFile("rencana_2028.xlsx", sheets).year).toBe(2028);
    expect(parseKpiFile("rencana.xlsx", sheets).year).toBeNull();
  });

  it("capaian di file ikut terbaca", () => {
    expect(parse([row({ actual: 3 })]).rows[0]?.actuals?.[0]).toBe(3);
  });

  it("baris yang bermasalah dilewati dengan alasan", () => {
    const file = parse([
      row(),
      row(),
      row({ code: "" }),
      row({ code: "X.2", month: "dua" }),
      row({ code: "X.3", month: -1 }),
      row({ code: "X.4", yearly: 99 }),
    ]);
    expect(file.rows).toHaveLength(1);
    expect(file.errors).toEqual([
      "Baris 4 (X.1.1): kode sudah dipakai baris lain.",
      "Baris 5: kolom nomor strategy kosong.",
      "Baris 6 (X.2): target per bulan harus angka 0 atau lebih.",
      "Baris 7 (X.3): target per bulan harus angka 0 atau lebih.",
      "Baris 8 (X.4): target tahunan 99 tidak sama dengan jumlah 12 bulan (30).",
    ]);
  });

  it("file lain ditolak dengan pesan yang jelas", () => {
    expect(
      parseKpiFile("a.xlsx", [{ name: "S", rows: [["Produk", "Q1"]] }]).errors,
    ).toHaveLength(1);
    const short = HEADER.filter((title) => title !== "Des Target");
    expect(
      parseKpiFile("a.xlsx", [{ name: "S", rows: [short] }]).errors[0],
    ).toMatch(/12 bulan tidak lengkap/);
  });
});

describe("matchPerson", () => {
  const people = [
    { id: "1", full_name: "Robin Putra Example", short_name: "Robin" },
    { id: "2", full_name: "Sam Example", short_name: "Sam" },
    { id: "3", full_name: "Sam Example Putri", short_name: "Sam" },
  ];

  it("mencocokkan nama lengkap atau sebagian yang tidak ambigu", () => {
    expect(matchPerson("robin  PUTRA", people)).toBe("1");
    expect(matchPerson("Sam Example", people)).toBe("2");
    expect(matchPerson("Robin Putra Example, S.Kom", people)).toBe("1");
  });

  it("nama yang meragukan dipilih sendiri oleh admin", () => {
    expect(matchPerson("Sam", people)).toBeNull();
    expect(matchPerson("Example Sam Tambahan Putri", people)).toBeNull();
    expect(matchPerson("Kim", people)).toBeNull();
    expect(matchPerson("", people)).toBeNull();
  });
});

describe("planKpiImport", () => {
  it("menandai yang baru, berubah, sama, dan yang hilang dari file", () => {
    const file = parse([
      row(),
      row({ code: "X.1.2", unit: "Event" }),
      row({ code: "X.1.3" }),
    ]);
    const stored = (code: string): KpiView => {
      const source = parse([row({ code })]).rows[0];
      if (!source) throw new Error("fixture");
      const { pic_name, actuals: _actuals, ...rest } = source;
      return {
        ...rest,
        id: code,
        tenant_id: "mkt",
        year: 2027,
        position: 0,
        pic: { name: pic_name, id: null, full_name: null, short_name: null },
        results: [],
        editable: false,
      };
    };
    const plan = planKpiImport(file, [
      stored("X.1.1"),
      stored("X.1.2"),
      stored("X.9"),
    ]);
    expect(plan.changes.map((change) => change.status)).toEqual([
      "same",
      "changed",
      "new",
    ]);
    expect(plan.missing.map((item) => item.code)).toEqual(["X.9"]);
  });

  it("capaian di file hanya mengisi bulan yang masih kosong", () => {
    const file = parse([row({ actual: 3 })]);
    const source = file.rows[0];
    if (!source) throw new Error("fixture");
    const { pic_name, actuals: _actuals, ...rest } = source;
    const item: KpiView = {
      ...rest,
      id: "k",
      tenant_id: "mkt",
      year: 2027,
      position: 0,
      pic: { name: pic_name, id: null, full_name: null, short_name: null },
      results: MONTH_LABELS.map((_, index) => ({
        month: index + 1,
        value: 1,
        note: "",
        evidence: [],
        updated_at: 0,
        updated_by: null,
      })),
      editable: false,
    };
    expect(planKpiImport(file, [item]).changes[0]?.status).toBe("same");
    expect(
      planKpiImport(file, [{ ...item, results: [] }]).changes[0]?.status,
    ).toBe("changed");
  });
});
