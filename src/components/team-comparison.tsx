import { formatRupiah, formatUsd } from "@shared/format";
import { TENANT_DIVISION_LABELS, type TenantDivision } from "@shared/tenant";
import type { ReportSummary } from "@shared/types";
import { useQuery } from "@tanstack/react-query";
import { type CSSProperties, useState } from "react";
import { ReportCardHeader, ViewToggle } from "@/components/report-card-header";
import { SegmentedControl } from "@/components/segmented-control";
import { TenantKpiTable } from "@/components/tenant-kpi-table";
import { Card, CardContent } from "@/components/ui/card";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { useReveal } from "@/hooks/use-reveal";
import { meQueryOptions } from "@/lib/me";
import {
  COMPARISON_METRIC_LABELS,
  COMPARISON_METRICS,
  type ComparisonMetric,
  type ComparisonTeam,
  type DivisionSummary,
  formatMetric,
  metricMax,
  metricValue,
  summarizeDivisions,
} from "@/lib/team-comparison";
import { cn } from "@/lib/utils";

/**
 * Warna identitas divisi, tetap apa pun filternya (warna mengikuti entitas,
 * bukan peringkat). Pasangan --chart-1/--chart-2 lolos validasi CVD di light
 * dan dark; kontras hijau di light di bawah 3:1, jadi nilai selalu ditulis
 * sebagai label dan tabel tersedia.
 */
const DIVISION_COLOR: Record<TenantDivision, string> = {
  tps: "var(--chart-1)",
  ps: "var(--chart-2)",
};

type View = "chart" | "table";
const VIEWS: { value: View; label: string }[] = [
  { value: "chart", label: "Grafik" },
  { value: "table", label: "Tabel" },
];

/**
 * Perbandingan tim (Pilihan_Tenant > 1): bar per tim dikelompokkan per divisi
 * untuk satu metrik pilihan, plus porsi TPS vs PS bila keduanya terpilih.
 */
export function TeamComparison({
  rows,
}: {
  rows: NonNullable<ReportSummary["by_tenant"]>;
}) {
  const [view, setView] = useState<View>("chart");
  const [metric, setMetric] = useState<ComparisonMetric>("pipeline");
  const { data: me } = useQuery(meQueryOptions);
  const { revealProps } = useReveal<HTMLDivElement>();

  const divisionOf = new Map(
    (me?.tenants.access ?? []).map((t) => [t.id, t.division]),
  );
  const teams: ComparisonTeam[] = rows.map(({ tenant, kpi }) => ({
    id: tenant.id,
    name: tenant.name,
    division: divisionOf.get(tenant.id) ?? "tps",
    kpi,
  }));
  const summaries = summarizeDivisions(teams, metric);
  const max = metricMax(teams, metric);

  return (
    <Card className="motion-reveal min-w-0" {...revealProps}>
      <ReportCardHeader
        title="Perbandingan tim"
        subtitle={`${teams.length} tim terpilih${summaries.length > 1 ? " dari TPS dan PS" : ""}`}
        actions={
          <ViewToggle
            value={view}
            onChange={setView}
            options={VIEWS}
            label="Tampilan Perbandingan tim"
          />
        }
      />
      <CardContent key={view} className="motion-fade flex flex-col gap-6">
        {view === "table" ? (
          <TenantKpiTable rows={rows} bare />
        ) : (
          <>
            <SegmentedControl
              value={metric}
              onChange={setMetric}
              label="Metrik perbandingan"
              className="max-w-full overflow-x-auto"
              options={COMPARISON_METRICS.map((m) => ({
                value: m,
                label: COMPARISON_METRIC_LABELS[m],
              }))}
            />
            {summaries.length > 1 ? (
              <DivisionSplit summaries={summaries} metric={metric} />
            ) : null}
            <div
              className={cn(
                "grid gap-6",
                summaries.length > 1 && "lg:grid-cols-2",
              )}
            >
              {summaries.map((summary) => (
                <DivisionBars
                  key={summary.division}
                  summary={summary}
                  metric={metric}
                  max={max}
                />
              ))}
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}

/** Porsi TPS vs PS. Win Rate tidak aditif, jadi ditampilkan berdampingan tanpa bar porsi. */
function DivisionSplit({
  summaries,
  metric,
}: {
  summaries: DivisionSummary[];
  metric: ComparisonMetric;
}) {
  const additive = metric !== "win_rate";
  const total = summaries.reduce((sum, s) => sum + (s.value ?? 0), 0);
  return (
    <div className="flex flex-col gap-3 rounded-xl bg-raised p-4">
      <div className="grid grid-cols-2 gap-4">
        {summaries.map((s) => (
          <div key={s.division} className="flex min-w-0 flex-col gap-1">
            <span className="flex items-center gap-2 text-muted-foreground text-xs">
              <span
                aria-hidden="true"
                className="h-2 w-4 rounded-full"
                style={{ background: DIVISION_COLOR[s.division] }}
              />
              {TENANT_DIVISION_LABELS[s.division]} · {s.teams.length} tim
            </span>
            <span className="truncate font-light text-2xl tabular-nums tracking-tight">
              {formatMetric(s.value, metric)}
            </span>
            {additive && total > 0 ? (
              <span className="text-muted-foreground text-xs tabular-nums">
                {Math.round(((s.value ?? 0) / total) * 100)}% dari total
              </span>
            ) : null}
          </div>
        ))}
      </div>
      {additive && total > 0 ? (
        <div
          className="flex h-2.5 gap-0.5 overflow-hidden rounded-full"
          role="img"
          aria-label={summaries
            .map(
              (s) =>
                `${TENANT_DIVISION_LABELS[s.division]} ${Math.round(((s.value ?? 0) / total) * 100)}%`,
            )
            .join(", ")}
        >
          {summaries.map((s) => (
            <span
              key={s.division}
              className="motion-grow-x h-full transition-[flex-grow] duration-700 ease-enterprise"
              style={{
                flexGrow: s.value ?? 0,
                flexBasis: 0,
                background: DIVISION_COLOR[s.division],
              }}
            />
          ))}
        </div>
      ) : null}
    </div>
  );
}

function DivisionBars({
  summary,
  metric,
  max,
}: {
  summary: DivisionSummary;
  metric: ComparisonMetric;
  max: number;
}) {
  return (
    <section
      aria-label={`${TENANT_DIVISION_LABELS[summary.division]}, ${COMPARISON_METRIC_LABELS[metric]}`}
      className="flex min-w-0 flex-col gap-1"
    >
      <header className="flex items-baseline justify-between gap-2 border-b pb-2">
        <h3 className="font-medium text-sm">
          {TENANT_DIVISION_LABELS[summary.division]}
        </h3>
        <span className="text-muted-foreground text-xs tabular-nums">
          {metric === "win_rate" ? "Gabungan" : "Total"}{" "}
          {formatMetric(summary.value, metric)}
        </span>
      </header>
      <ul className="flex flex-col">
        {summary.teams.map((team, index) => (
          <TeamBar
            key={team.id}
            team={team}
            metric={metric}
            max={max}
            index={index}
          />
        ))}
      </ul>
    </section>
  );
}

function TeamBar({
  team,
  metric,
  max,
  index,
}: {
  team: ComparisonTeam;
  metric: ComparisonMetric;
  max: number;
  index: number;
}) {
  const value = metricValue(team.kpi, metric);
  const ratio = Math.min(1, Math.max(0, (value ?? 0) / max));
  const { kpi } = team;
  return (
    <li>
      <Tooltip>
        <TooltipTrigger asChild>
          {/* Seluruh baris jadi target hover/fokus, lebih besar dari bar-nya. */}
          <div
            // biome-ignore lint/a11y/noNoninteractiveTabindex: baris perlu fokus keyboard supaya tooltip rincian KPI bisa dibuka tanpa mouse.
            tabIndex={0}
            className="grid grid-cols-[minmax(0,7rem)_minmax(0,1fr)_auto] items-center gap-3 rounded-lg px-2 py-2.5 outline-none transition-colors duration-150 ease-enterprise hover:bg-raised focus-visible:ring-2 focus-visible:ring-ring"
          >
            <span className="truncate text-sm">{team.name}</span>
            <span className="h-3 overflow-hidden rounded-r-[4px]">
              <span
                className="motion-grow-x block h-full rounded-r-[4px] transition-[width] duration-700 ease-enterprise"
                style={
                  {
                    width: `${ratio * 100}%`,
                    background: DIVISION_COLOR[team.division],
                    "--enter-delay": `${120 + index * 60}ms`,
                  } as CSSProperties
                }
              />
            </span>
            <span className="min-w-16 text-right font-medium text-sm tabular-nums">
              {formatMetric(value, metric)}
            </span>
          </div>
        </TooltipTrigger>
        <TooltipContent
          side="top"
          className="flex flex-col gap-1 rounded-xl px-3 py-2 text-xs"
        >
          <span className="font-medium">{team.name}</span>
          <span>
            {kpi.projects_handled} project · {kpi.close_won} won ·{" "}
            {kpi.close_lost} lost
          </span>
          <span className="tabular-nums">
            {kpi.pipeline_count} pipeline ·{" "}
            {formatRupiah(kpi.pipeline_value_idr)} ·{" "}
            {formatUsd(kpi.pipeline_value_usd)}
          </span>
          <span>Win Rate {formatMetric(kpi.win_rate, "win_rate")}</span>
        </TooltipContent>
      </Tooltip>
    </li>
  );
}
