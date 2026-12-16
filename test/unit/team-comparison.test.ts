import { describe, expect, it } from "vitest";
import type { ReportKpi } from "../../shared/types";
import {
  type ComparisonTeam,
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
