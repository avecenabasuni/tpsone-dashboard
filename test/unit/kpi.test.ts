import { describe, expect, it } from "vitest";
import {
  countStatuses,
  flattenKpis,
  kpiPeople,
  kpiRow,
  kpiTree,
  monthToReport,
  parseKpiNumber,
  quarterKpis,
  unreportedMonths,
} from "../../shared/kpi";
import { kpiResultSchema } from "../../shared/schemas/kpi";
import type { KpiView } from "../../shared/types";

const MONTHLY = Array.from({ length: 12 }, () => 10);
/** Target 5 di Maret, Juni, September, dan Desember. */
const QUARTERLY = Array.from({ length: 12 }, (_, i) => (i % 3 === 2 ? 5 : 0));
const APRIL = "2027-04-15";

function kpi(code: string, patch: Partial<KpiView> = {}): KpiView {
  return {
    id: code,
    tenant_id: "mkt",
    year: 2027,
    code,
    parent_code: null,
    position: 0,
    category: "Customer",
    objective: "",
    goal: "",
    title: `Kegiatan ${code}`,
    measurement: "",
    unit: "Post",
    pic: { name: "Robin", id: null, full_name: null, short_name: null },
    months: MONTHLY,
    results: [],
    editable: false,
    ...patch,
  };
}

function results(values: Record<number, number>): KpiView["results"] {
  return Object.entries(values).map(([month, value]) => ({
    month: Number(month),
    value,
    note: "",
    evidence: [],
    updated_at: 0,
    updated_by: null,
  }));
}

const status = (item: KpiView, today = APRIL) => kpiRow(item, today).status;

describe("status KPI", () => {
  it("memakai target kumulatif sampai bulan yang sudah lewat", () => {
    expect(
      status(kpi("A", { results: results({ 1: 10, 2: 10, 3: 10 }) })),
    ).toBe("on_track");
    // Kurang di Februari boleh ditutup di Maret.
    expect(status(kpi("A", { results: results({ 1: 10, 3: 20 }) }))).toBe(
      "on_track",
    );
    expect(status(kpi("A", { results: results({ 1: 10, 2: 19 }) }))).toBe(
      "behind",
    );
  });

  it("KPI kuartalan tidak telat di Januari dan Februari", () => {
    const item = kpi("Q", { months: QUARTERLY });
    expect(status(item, "2027-02-20")).toBe("upcoming");
    expect(status(item, "2027-03-31")).toBe("upcoming");
    expect(status(item, "2027-04-01")).toBe("behind");
  });

  it("tercapai begitu target setahun terpenuhi, walau lebih awal", () => {
    const item = kpi("Q", { months: QUARTERLY, results: results({ 1: 20 }) });
    expect(status(item, "2027-01-31")).toBe("achieved");
  });

  it("tahun yang belum mulai tidak dianggap telat", () => {
    expect(status(kpi("A"), "2026-12-24")).toBe("upcoming");
    expect(status(kpi("A"), "2028-01-01")).toBe("behind");
  });

  it("angka desimal tidak gagal karena pembulatan", () => {
    const item = kpi("D", {
      months: MONTHLY.map(() => 0.1),
      results: results({ 1: 0.1, 2: 0.1, 3: 0.1 }),
    });
    expect(status(item)).toBe("on_track");
  });

  it("KPI tanpa target tidak pernah tercapai atau telat", () => {
    const row = kpiRow(kpi("Z", { months: MONTHLY.map(() => 0) }), APRIL);
    expect(row).toMatchObject({ status: "upcoming", ratio: null });
  });
});

describe("induk dan turunan", () => {
  it("ringkasan hanya menghitung KPI utama", () => {
    const tree = kpiTree(
      [
        kpi("1", { parent_code: "OBJ" }),
        kpi("1.1", { parent_code: "1" }),
        kpi("1.1.1", { parent_code: "1.1" }),
        kpi("2"),
      ],
      APRIL,
    );
    expect(tree.map((node) => node.item.code)).toEqual(["1", "2"]);
    expect(flattenKpis(tree).map((node) => node.item.code)).toEqual([
      "1",
      "1.1",
      "1.1.1",
      "2",
    ]);
    expect(countStatuses(tree)).toMatchObject({ behind: 2, achieved: 0 });
  });

  it("induk yang saling menunjuk tidak menghilangkan baris", () => {
    const tree = kpiTree(
      [
        kpi("A", { parent_code: "B" }),
        kpi("B", { parent_code: "A" }),
        kpi("C", { parent_code: "C" }),
        kpi("D", { parent_code: "A" }),
      ],
      APRIL,
    );
    const codes = flattenKpis(tree).map((node) => node.item.code);
    expect(codes.sort()).toEqual(["A", "B", "C", "D"]);
  });

  it("kode yang sama di tim lain bukan induknya", () => {
    const tree = kpiTree(
      [kpi("1"), kpi("1.1", { parent_code: "1", tenant_id: "lain" })],
      APRIL,
    );
    expect(tree).toHaveLength(2);
  });

  const notes = (parent: Partial<KpiView>, ...children: Partial<KpiView>[]) =>
    flattenKpis(
      kpiTree(
        [
          kpi("1", parent),
          ...children.map((child, i) =>
            kpi(`1.${i}`, { parent_code: "1", ...child }),
          ),
        ],
        APRIL,
      ),
    ).flatMap((node) => node.notes);

  it("turunan yang jumlahnya sama, atau membawa target induk, tidak ditandai", () => {
    const half = MONTHLY.map(() => 5);
    expect(notes({}, { months: half }, { months: half })).toEqual([]);
    expect(notes({}, {}, {})).toEqual([]);
    // Beda bulan di kuartal yang sama masih cocok.
    expect(
      notes(
        { months: QUARTERLY },
        { months: MONTHLY.map((_, i) => (i % 3 ? 0 : 5)) },
      ),
    ).toEqual([]);
  });

  it("target yang beda dan satuan yang janggal ditandai", () => {
    const [target] = notes({}, { months: MONTHLY.map(() => 4) });
    expect(target).toBe(
      "Target per kuartal 30 / 30 / 30 / 30, sedangkan jumlah turunannya 12 / 12 / 12 / 12.",
    );
    expect(notes({}, { unit: "IDR Juta" })).toEqual([
      'Satuannya "IDR Juta", sedangkan KPI induknya "Post".',
    ]);
  });

  it("satuan ya atau tidak tidak dibandingkan dengan jumlah", () => {
    expect(
      notes({}, { unit: "Tercapai / Belum", months: MONTHLY.map(() => 1) }),
    ).toEqual([]);
  });
});

describe("kuartal dan PIC", () => {
  it("hanya KPI bertarget di kuartal itu, yang belum tercapai lebih dulu", () => {
    const rows = kpiTree(
      [
        kpi("selesai", { results: results({ 4: 30 }) }),
        kpi("kosong", { months: MONTHLY.map((_, i) => (i === 0 ? 1 : 0)) }),
        kpi("kurang", { results: results({ 3: 99, 4: 5 }) }),
      ],
      APRIL,
    );
    expect(
      quarterKpis(rows, 2).map(({ row, target, actual, reached }) => [
        row.item.code,
        target,
        actual,
        reached,
      ]),
    ).toEqual([
      ["kurang", 30, 5, false],
      ["selesai", 30, 30, true],
    ]);
  });

  it("kelebihan satu KPI tidak menutupi KPI lain di progres PIC", () => {
    const linked = {
      name: "Sam",
      id: "p1",
      full_name: "Sam Example",
      short_name: "Sam",
    };
    const people = kpiPeople(
      kpiTree(
        [
          kpi("A", { pic: linked, results: results({ 1: 600 }) }),
          kpi("B", { pic: { ...linked, name: "Sam E." } }),
          kpi("C"),
        ],
        APRIL,
      ),
    );
    expect(
      people.map(({ key, name, linked, rows, progress }) => ({
        key,
        name,
        linked,
        count: rows.length,
        progress,
      })),
    ).toEqual([
      { key: "p1", name: "Sam Example", linked: true, count: 2, progress: 0.5 },
      {
        key: "name:Robin",
        name: "Robin",
        linked: false,
        count: 1,
        progress: 0,
      },
    ]);
  });
});

describe("isi capaian", () => {
  it("membaca angka dengan titik atau koma", () => {
    expect(parseKpiNumber("712,5")).toBe(712.5);
    expect(parseKpiNumber("712.5")).toBe(712.5);
    expect(parseKpiNumber(" 1.250 ")).toBe(1250);
    expect(parseKpiNumber("1.250.000,25")).toBe(1_250_000.25);
    expect(parseKpiNumber("0")).toBe(0);
    for (const bad of ["", "-1", "10%", "1,2,3", "1.25.000", "1e5"]) {
      expect(parseKpiNumber(bad)).toBeNull();
    }
  });

  it("membuka bulan yang terlewat, lalu bulan berjalan", () => {
    const row = (values: Record<number, number>) =>
      kpiRow(kpi("A", { results: results(values) }), APRIL);
    expect(monthToReport(row({ 1: 10 }), APRIL)).toBe(2);
    expect(monthToReport(row({ 1: 10, 2: 0, 3: 1 }), APRIL)).toBe(4);
    expect(unreportedMonths(row({ 1: 10 }), APRIL)).toEqual([2, 3]);
    expect(unreportedMonths(row({ 1: 10, 2: 0, 3: 1 }), APRIL)).toEqual([]);
    expect(monthToReport(row({}), "2026-12-24")).toBe(1);
  });

  it("bukti hanya link https tanpa kata sandi", () => {
    const parse = (url: string) =>
      kpiResultSchema.safeParse({ value: 1, evidence: [url] }).success;
    expect(parse("https://example.invalid/post/1")).toBe(true);
    for (const bad of [
      "http://example.invalid",
      "javascript:alert(1)",
      "https://user:pass@example.invalid",
      "example.invalid/post",
      "https://example.invalid/a b",
    ]) {
      expect(parse(bad)).toBe(false);
    }
    expect(kpiResultSchema.safeParse({ value: -1 }).success).toBe(false);
    expect(kpiResultSchema.safeParse({ value: null }).success).toBe(true);
  });
});
