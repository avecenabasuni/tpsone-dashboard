import { describe, expect, it } from "vitest";
import type { ReportKpi } from "../../shared/types";
import {
  type ComparisonTeam,
  divisionTrendRows,
  formatMetric,
  metricMax,
  summarizeDivisions,
} from "../../src/lib/team-comparison";

function kpi(partial: Partial<ReportKpi>): ReportKpi {
  return {
    projects_handled: 0,
    close_won: 0,
    close_lost: 0,
    poc: 0,
    bundle: 0,
    pipeline_count: 0,
    pipeline_value_idr: 0,
    pipeline_value_usd: 0,
    win_rate: null,
    ...partial,
  };
}

const teams: ComparisonTeam[] = [
  {
    id: "tps1",
    name: "TPS 1",
    division: "tps",
    kpi: kpi({
      projects_handled: 6,
      close_won: 3,
      close_lost: 1,
      win_rate: 0.75,
      pipeline_value_idr: 4_000_000_000,
    }),
  },
  {
    id: "tps2",
    name: "TPS 2",
    division: "tps",
    kpi: kpi({
      projects_handled: 4,
      close_won: 1,
      close_lost: 3,
      win_rate: 0.25,
      pipeline_value_idr: 1_000_000_000,
    }),
  },
  {
    id: "ps1",
    name: "PS 1",
    division: "ps",
    kpi: kpi({ projects_handled: 2 }),
  },
];

describe("summarizeDivisions", () => {
  it("menjumlahkan metrik aditif per divisi, TPS dulu", () => {
    const summary = summarizeDivisions(teams, "projects");
    expect(summary.map((s) => [s.division, s.value])).toEqual([
      ["tps", 10],
      ["ps", 2],
    ]);
  });

  it("Win Rate divisi dihitung ulang dari Close Won/Lost gabungan, bukan rata-rata", () => {
    const [tps, ps] = summarizeDivisions(teams, "win_rate");
    expect(tps?.value).toBe(0.5);
    expect(ps?.value).toBeNull();
  });

  it("divisi tanpa tim tidak muncul", () => {
    expect(summarizeDivisions(teams.slice(0, 2), "projects")).toHaveLength(1);
  });
});

describe("metricMax", () => {
  it("nilai terbesar, Win Rate selalu 1, minimal 1", () => {
    expect(metricMax(teams, "pipeline")).toBe(4_000_000_000);
    expect(metricMax(teams, "win_rate")).toBe(1);
    expect(metricMax([teams[2] as ComparisonTeam], "close_won")).toBe(1);
  });
});

describe("formatMetric", () => {
  it("format per metrik", () => {
    expect(formatMetric(null, "win_rate")).toBe("–");
    expect(formatMetric(0.5, "win_rate")).toBe("50%");
    expect(formatMetric(1200, "projects")).toBe("1.200");
    expect(formatMetric(13_520_000_000, "pipeline")).toMatch(/^Rp 13,5/);
  });
});

describe("divisionTrendRows", () => {
  const kpiOf = (won: number, lost: number, handled: number): ReportKpi => ({
    projects_handled: handled,
    close_won: won,
    close_lost: lost,
    poc: 0,
    bundle: 0,
    pipeline_count: 0,
    pipeline_value_idr: handled * 1000,
    pipeline_value_usd: 0,
    win_rate: won + lost === 0 ? null : won / (won + lost),
  });

  it("satu baris per bulan, kolom per divisi, Win Rate null tetap null", () => {
    const rows = divisionTrendRows(
      [
        {
          division: "tps",
          trend: [
            { month: "2026-10", kpi: kpiOf(0, 0, 3) },
            { month: "2026-11", kpi: kpiOf(1, 1, 4) },
          ],
        },
        {
          division: "ps",
          trend: [
            { month: "2026-10", kpi: kpiOf(2, 0, 5) },
            { month: "2026-11", kpi: kpiOf(0, 0, 0) },
          ],
        },
      ],
      "win_rate",
    );
    expect(rows).toEqual([
      { month: "2026-10", tps: null, ps: 1 },
      { month: "2026-11", tps: 0.5, ps: null },
    ]);
  });

  it("divisi dengan tren lebih pendek mendapat null, daftar kosong = tanpa baris", () => {
    expect(
      divisionTrendRows(
        [
          {
            division: "tps",
            trend: [
              { month: "2026-10", kpi: kpiOf(0, 0, 3) },
              { month: "2026-11", kpi: kpiOf(0, 0, 4) },
            ],
          },
          {
            division: "ps",
            trend: [{ month: "2026-10", kpi: kpiOf(0, 0, 1) }],
          },
        ],
        "projects",
      ),
    ).toEqual([
      { month: "2026-10", tps: 3, ps: 1 },
      { month: "2026-11", tps: 4, ps: null },
    ]);
    expect(divisionTrendRows([], "projects")).toEqual([]);
  });
});
