// Import target dari workbook quota dan Hoshin Plan, serta perhitungan halaman
// Hoshin Plan. Semua angka dan brand rekaan.
import { describe, expect, it } from "vitest";
import {
  brandKey,
  defaultFiscalStart,
  findByBrand,
  knownAliases,
} from "../../shared/brands";
import {
  fiscalYear,
  hoshinRows,
  hoshinTotals,
  monthsDone,
  splitEvenly,
  sum,
} from "../../shared/hoshin";
import { parseTargetFile, planTargetImport } from "../../shared/target-import";
import type { TargetView } from "../../shared/types";

const zero = () => Array<number>(12).fill(0);

function target(over: Partial<TargetView> = {}): TargetView {
  const months = over.months ?? Array<number>(12).fill(100);
  return {
    id: over.product_name ?? "t",
    product_name: "Acme",
    year: 2027,
    currency: "USD",
    q1: 0,
    q2: 0,
    q3: 0,
    q4: 0,
    total: sum(months),
    updated_at: 0,
    months,
    actuals: zero(),
    tier: null,
    fy_start: null,
    principal_ytd: null,
    previous_actual: null,
    aliases: [],
    usd_idr_rate: null,
    ...over,
  };
}

const QUOTA = {
  name: "Quota Division 2027",
  rows: [
    [null, 15000, null, null, null],
    ["No", "Product Name", "Quota Principal USD", "Quota Principal IDR", "D"],
    [null, null, null, null, "CME"],
    [1, "ACME-ISG", 1_000_000, 15_000_000_000, 1],
    [2, "Globex", 500, 9_000_000, 1],
    [3, "Globex", 700, 1, 1],
    [4, "Initech", "TBA", null, null],
    [null, null, 1_000_500, 1, 1],
  ],
};

const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];
const HOSHIN = {
  name: "Sheet1",
  rows: [
    [
      "No",
      "Tier Product",
      "Brand",
      "Fiscal Year Principal",
      null,
      "Target Principal",
      "YTD Performance (Principal)",
      null,
    ],
    [null, null, null, "Start FY", "End FY", null, "USD", "%"].concat(
      "2024 Achievement",
      MONTHS,
    ),
    [1, "Tier 1", "ACME ISG", new Date("2024-11-01"), null, 1200, 700.4, 0.5]
      .concat(90)
      .concat([10.6, 20, 30, 40, 50, 60, 70, 80, 90, 100, 110, 120]),
    [2, null, "Globex", new Date("2025-01-01"), null, 60, null, null, 5, 1],
    [11, "Tier 2", "Hooli", null, null, 24, 3, 0.1, null, -5],
    [null, null, null, null, null, 99, 98],
  ],
};

describe("nama brand", () => {
  it("mengabaikan huruf besar, spasi, dan tanda hubung", () => {
    expect(brandKey("DELL-ISG")).toBe(brandKey("Dell ISG"));
    expect(brandKey("AWS (ARR)")).toBe("awsarr");
    expect(brandKey(" - ")).toBe("-");
  });

  it("nama sendiri menang atas nama lain", () => {
    const items = [
      target({ product_name: "Old", aliases: ["New"] }),
      target({ product_name: "New" }),
    ];
    expect(findByBrand(items, "NEW")?.product_name).toBe("New");
    expect(findByBrand([items[0] as TargetView], "new")?.product_name).toBe(
      "Old",
    );
    expect(knownAliases("dell esg")).toEqual(["DELL-ISG"]);
    expect(knownAliases("Acme")).toEqual([]);
  });

  it("awal FY mengikuti tahun yang memuat sebagian besar bulannya", () => {
    expect(defaultFiscalStart("HPE", 2027)).toBe("2026-11");
    expect(defaultFiscalStart("Cisco", 2027)).toBe("2026-08");
    expect(defaultFiscalStart("Dell-CSG", 2027)).toBe("2027-02");
    expect(defaultFiscalStart("Acme", 2027)).toBe("2027-01");
  });
});

describe("parseTargetFile", () => {
  it("workbook quota: tahun, kurs, dan target dibagi rata per bulan", () => {
    const file = parseTargetFile([{ name: "Lain", rows: [] }, QUOTA]);
    expect(file).toMatchObject({ kind: "quota", year: 2027 });
    expect(file.usd_idr_rate).toBe(15000);
    expect(file.rows.map((r) => r.product_name)).toEqual([
      "ACME-ISG",
      "Globex",
    ]);
    expect(file.rows[0]?.currency).toBe("USD");
    expect(sum(file.rows[0]?.months ?? [])).toBe(1_000_000);
    expect(file.errors).toHaveLength(2);
  });

  it("Hoshin Plan: realisasi bulanan, tier gabungan, FY, dan YTD principal", () => {
    const file = parseTargetFile([HOSHIN]);
    expect(file).toMatchObject({ kind: "hoshin", year: 2025 });
    expect(file.rows).toHaveLength(2);
    expect(file.rows[0]).toMatchObject({
      product_name: "ACME ISG",
      tier: 1,
      fy_start: "2024-11",
      principal_ytd: 700,
      previous_actual: 90,
      months: Array(12).fill(100),
    });
    expect(file.rows[0]?.actuals?.slice(0, 2)).toEqual([11, 20]);
    expect(file.rows[1]).toMatchObject({ tier: 1, principal_ytd: null });
    expect(file.rows[1]?.actuals).toEqual([1, ...Array(11).fill(0)]);
    expect(file.errors).toEqual([
      "Hooli: ada realisasi bulanan yang bukan angka positif.",
    ]);
  });

  it("export Rupiah ditolak, tidak dibaca sebagai USD", () => {
    const rows = HOSHIN.rows.map((row) =>
      row.map((value) => (value === "USD" ? "IDR" : value)),
    );
    const file = parseTargetFile([{ ...HOSHIN, rows }]);
    expect(file).toMatchObject({ kind: "hoshin", year: 2025, rows: [] });
    expect(file.errors[0]).toMatch(/Rupiah/);
  });

  it("tabel Q1-Q4 lama tetap terbaca", () => {
    const file = parseTargetFile([
      {
        name: "csv",
        rows: [
          ["Produk", "Mata uang", "Q1", "Q2", "Q3", "Q4"],
          ["Acme", "IDR", 10, 0, 0, 3],
        ],
      },
    ]);
    expect(file.kind).toBe("quarters");
    expect(file.rows[0]?.months).toEqual([3, 3, 4, 0, 0, 0, 0, 0, 0, 1, 1, 1]);
  });
});

describe("planTargetImport", () => {
  const file = parseTargetFile([QUOTA]);

  it("target baru mendapat awal FY; target sama tidak menimpa pembagian bulan", () => {
    const custom = [1_000_000, ...Array<number>(11).fill(0)];
    const changes = planTargetImport(
      file,
      [
        target({
          product_name: "Storage",
          aliases: ["acme isg"],
          months: custom,
        }),
      ],
      2027,
    );
    expect(changes.map((c) => c.status)).toEqual(["same", "new"]);
    expect(changes[0]?.current?.product_name).toBe("Storage");
    expect(changes[0]?.row).not.toHaveProperty("months");
    expect(changes[1]?.row.fy_start).toBe("2027-01");
  });

  it("total berbeda atau mata uang lain dianggap perubahan atau target baru", () => {
    const items = [
      target({ product_name: "ACME-ISG" }),
      target({ product_name: "Globex", currency: "IDR" }),
    ];
    const changes = planTargetImport(file, items, 2027);
    expect(changes.map((c) => c.status)).toEqual(["changed", "new"]);
    expect(changes[0]?.row.months).toHaveLength(12);
  });
});

describe("perhitungan Hoshin Plan", () => {
  it("bagi rata tidak kehilangan sisa", () => {
    for (const total of [0, 7, 1_000_003, 25_000_001]) {
      expect(sum(splitEvenly(total))).toBe(total);
    }
  });

  it("sisa bulan FY sama dengan cara hitung di Excel", () => {
    const at = "2025-12-31";
    expect(fiscalYear("2025-01", at)).toMatchObject({
      end: "2025-12",
      remaining: 0,
    });
    expect(fiscalYear("2025-02", at).remaining).toBe(1);
    expect(fiscalYear("2025-11", at)).toMatchObject({
      end: "2026-10",
      remaining: 10,
    });
    expect(fiscalYear("2027-02", at).remaining).toBe(12);
    expect(fiscalYear("2024-11", at).remaining).toBe(0);
    expect(monthsDone(2027, "2027-04-10")).toBe(3);
    expect(monthsDone(2027, "2026-12-22")).toBe(0);
    expect(monthsDone(2027, "2029-01-01")).toBe(12);
  });

  const base = {
    year: 2027,
    won: [],
    source: "report" as const,
    currency: "USD" as const,
    rate: null,
    today: "2027-06-01",
  };

  it("YTD principal kosong dihitung dari FY yang melewati pergantian tahun", () => {
    const last = target({
      product_name: "Acme Lama",
      aliases: ["Acme"],
      year: 2026,
      actuals: [1000, ...Array<number>(9).fill(0), 30, 40],
    });
    const now = target({
      fy_start: "2026-11",
      actuals: [5, ...Array<number>(10).fill(0), 7],
    });
    const itemsByYear = new Map([
      [2026, [last]],
      [2027, [now]],
    ]);
    const [row] = hoshinRows({ ...base, itemsByYear });
    // Nov + Des 2026 + Jan 2027. Desember 2027 sudah FY berikutnya.
    expect(row?.principalYtd).toBe(75);
    expect(row?.principalEstimated).toBe(true);
    expect(row?.previousActual).toBe(1070);
    expect(row?.actualTotal).toBe(12);
    expect(row?.gap).toBe(1125);
  });

  it("kurs menggabungkan mata uang; tanpa kurs hanya satu mata uang", () => {
    const itemsByYear = new Map([
      [
        2027,
        [
          target({ principal_ytd: 600 }),
          target({ product_name: "Globex", currency: "IDR" }),
        ],
      ],
    ]);
    expect(hoshinRows({ ...base, itemsByYear })).toHaveLength(1);
    const rows = hoshinRows({ ...base, itemsByYear, rate: 10 });
    expect(rows.map((r) => r.target)).toEqual([1200, 120]);
    expect(rows[0]?.ratio).toBe(0.5);
    expect(hoshinTotals(rows)).toMatchObject({ target: 1320, gap: 720 });
  });

  it("Close Won RADAR per bulan memakai kurs yang sama", () => {
    const itemsByYear = new Map([[2027, [target()]]]);
    const won = [
      {
        name: "ACME",
        idr: [50, ...zero().slice(1)],
        usd: [3, ...zero().slice(1)],
      },
    ];
    const input = { ...base, itemsByYear, won, source: "won" as const };
    expect(hoshinRows(input)[0]?.actualMonths[0]).toBe(3);
    expect(hoshinRows({ ...input, rate: 10 })[0]?.actualMonths[0]).toBe(8);
  });

  it("kurs khusus brand menggantikan kurs tahunan, bukan mengaktifkannya", () => {
    const itemsByYear = new Map([
      [2027, [target({ usd_idr_rate: 20 }), target({ product_name: "B" })]],
    ]);
    const input = { ...base, itemsByYear, currency: "IDR" as const };
    const rows = hoshinRows({ ...input, rate: 10 });
    expect(rows.map((r) => r.target)).toEqual([24_000, 12_000]);
    expect(rows.map((r) => r.rate)).toEqual([20, 10]);
    expect(hoshinRows(input)).toHaveLength(0);
  });

  it("brand dengan target IDR dan USD tidak menghitung deal dua kali", () => {
    const itemsByYear = new Map([
      [
        2027,
        [
          target({ aliases: ["Acme ID"] }),
          target({ product_name: "Acme ID", currency: "IDR" }),
        ],
      ],
    ]);
    const won = [
      {
        name: "Acme",
        idr: [50, ...zero().slice(1)],
        usd: [3, ...zero().slice(1)],
      },
    ];
    const rows = hoshinRows({
      ...base,
      itemsByYear,
      won,
      source: "won",
      rate: 10,
    });
    expect(rows.map((r) => r.actualMonths[0])).toEqual([3, 5]);
    expect(hoshinTotals(rows).actualTotal).toBe(8);
  });
});
