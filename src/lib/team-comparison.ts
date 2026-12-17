// Angka untuk kartu Perbandingan tim (Management View): nilai metrik per tim
// dan ringkasan per divisi. Murni, tanpa React, supaya mudah dites.

import { TENANT_DIVISIONS, type TenantDivision } from "../../shared/tenant";
import type { ReportKpi } from "../../shared/types";

export const COMPARISON_METRICS = [
  "pipeline",
  "projects",
  "close_won",
  "win_rate",
] as const;
export type ComparisonMetric = (typeof COMPARISON_METRICS)[number];

export const COMPARISON_METRIC_LABELS: Record<ComparisonMetric, string> = {
  pipeline: "Pipeline (Rp)",
  projects: "Project",
  close_won: "Close Won",
  win_rate: "Win Rate",
};

export type ComparisonTeam = {
  id: string;
  name: string;
  division: TenantDivision;
  kpi: ReportKpi;
};

/** Nilai metrik satu KPI. Win Rate tanpa Close Won/Lost: null. */
export function metricValue(
  kpi: ReportKpi,
  metric: ComparisonMetric,
): number | null {
  switch (metric) {
    case "pipeline":
      return kpi.pipeline_value_idr;
    case "projects":
      return kpi.projects_handled;
    case "close_won":
      return kpi.close_won;
    case "win_rate":
      return kpi.win_rate;
  }
}

/**
 * Batas atas skala bar: nilai terbesar, atau 1 untuk Win Rate (skala 0–100%).
 * Minimal 1 supaya pembagian aman saat semua nol.
 */
export function metricMax(
  teams: readonly ComparisonTeam[],
  metric: ComparisonMetric,
): number {
  if (metric === "win_rate") return 1;
  return Math.max(1, ...teams.map((t) => metricValue(t.kpi, metric) ?? 0));
}

export type DivisionSummary = {
  division: TenantDivision;
  teams: ComparisonTeam[];
  /** Jumlah metrik aditif; untuk Win Rate dihitung ulang dari Close Won/Lost gabungan. */
  value: number | null;
};

/** Ringkasan per divisi yang punya tim, urutan TPS lalu PS. */
export function summarizeDivisions(
  teams: readonly ComparisonTeam[],
  metric: ComparisonMetric,
): DivisionSummary[] {
  return TENANT_DIVISIONS.map((division) => {
    const members = teams.filter((t) => t.division === division);
    return { division, teams: members, value: divisionValue(members, metric) };
  }).filter((summary) => summary.teams.length > 0);
}

function divisionValue(
  teams: readonly ComparisonTeam[],
  metric: ComparisonMetric,
): number | null {
  if (metric === "win_rate") {
    const won = teams.reduce((sum, t) => sum + t.kpi.close_won, 0);
    const lost = teams.reduce((sum, t) => sum + t.kpi.close_lost, 0);
    return won + lost === 0 ? null : won / (won + lost);
  }
  return teams.reduce((sum, t) => sum + (metricValue(t.kpi, metric) ?? 0), 0);
}

const compactRupiah = new Intl.NumberFormat("id-ID", {
  notation: "compact",
  maximumFractionDigits: 1,
});

/** Teks nilai untuk label bar: Rupiah ringkas, persen, atau bilangan. */
export function formatMetric(
  value: number | null,
  metric: ComparisonMetric,
): string {
  if (value === null) return "–";
  if (metric === "win_rate") return `${Math.round(value * 100)}%`;
  if (metric === "pipeline") return `Rp ${compactRupiah.format(value)}`;
  return value.toLocaleString("id-ID");
}

/**
 * Warna identitas divisi, tetap apa pun filternya (warna mengikuti entitas,
 * bukan peringkat). Pasangan --chart-1/--chart-2 lolos validasi CVD di light
 * dan dark; kontras hijau di light di bawah 3:1, jadi nilai selalu ditulis
 * sebagai label dan tabel tersedia.
 */
export const DIVISION_COLOR: Record<TenantDivision, string> = {
  tps: "var(--chart-1)",
  ps: "var(--chart-2)",
};

export type DivisionTrendRow = {
  month: string;
} & Partial<Record<TenantDivision, number | null>>;

/**
 * Baris grafik "TPS vs PS": satu baris per bulan, satu kolom per divisi
 * berisi nilai metrik (null untuk Win Rate tanpa Close Won/Lost).
 */
export function divisionTrendRows(
  divisions: readonly {
    division: TenantDivision;
    trend: readonly { month: string; kpi: ReportKpi }[];
  }[],
  metric: ComparisonMetric,
): DivisionTrendRow[] {
  const months = divisions[0]?.trend.map((point) => point.month) ?? [];
  return months.map((month, index) => {
    const row: DivisionTrendRow = { month };
    for (const division of divisions) {
      const point = division.trend[index];
      row[division.division] = point ? metricValue(point.kpi, metric) : null;
    }
    return row;
  });
}
