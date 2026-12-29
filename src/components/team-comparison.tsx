import { formatRupiah, formatUsd } from "@shared/format";
import { holdsDeals, TENANT_DIVISION_LABELS } from "@shared/tenant";
import type { ReportSummary } from "@shared/types";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { ReportCardHeader, ViewToggle } from "@/components/report-card-header";
import { SegmentedControl } from "@/components/segmented-control";
import { TenantKpiTable } from "@/components/tenant-kpi-table";
import { Card, CardContent } from "@/components/ui/card";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { REPORT_LABELS } from "@/lib/dashboard-labels";
import { meQueryOptions } from "@/lib/me";
import {
  COMPARISON_METRIC_LABELS,
  COMPARISON_METRICS,
  type ComparisonMetric,
  type ComparisonTeam,
  DIVISION_COLOR,
  formatMetric,
  metricMax,
  metricValue,
  summarizeDivisions,
} from "@/lib/team-comparison";

type View = "chart" | "table";
const VIEWS: { value: View; label: string }[] = [
  { value: "chart", label: "Grafik" },
  { value: "table", label: "Tabel" },
];

/**
 * Perbandingan tim (Pilihan_Tenant > 1): bar per tim dikelompokkan per divisi
 * pada skala yang sama. Satu deal dapat ditangani TPS dan PS sekaligus.
 */
export function TeamComparison({
  rows,
}: {
  rows: NonNullable<ReportSummary["by_tenant"]>;
}) {
  const [view, setView] = useState<View>("chart");
  const [metric, setMetric] = useState<ComparisonMetric>("pipeline");
  const { data: me } = useQuery(meQueryOptions);

  const divisionOf = new Map(
    (me?.tenants.access ?? []).flatMap((t) =>
      holdsDeals(t.division) ? [[t.id, t.division] as const] : [],
    ),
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
    <Card className="min-w-0 gap-4 [--panel-space:1rem] @min-[900px]/dashboard:[--panel-space:1.5rem]">
      <ReportCardHeader
        title="Perbandingan Tim"
        subtitle={`${teams.length} tim terpilih${summaries.length > 1 ? " dari TPS dan PS" : ""}`}
        actions={
          <ViewToggle
            value={view}
            onChange={setView}
            options={VIEWS}
            label="Tampilan Perbandingan Tim"
          />
        }
      />
      <CardContent
        key={view}
        className="@container/comparison motion-fade flex min-w-0 flex-col gap-3"
      >
        {view === "table" ? (
          <TenantKpiTable rows={rows} bare />
        ) : (
          <>
            <SegmentedControl
              value={metric}
              onChange={setMetric}
              label="Metrik Perbandingan"
              className="grid h-auto max-w-full w-full grid-cols-2 gap-1 @min-[440px]/comparison:grid-cols-4 [&>button]:min-h-9 [&>button]:whitespace-normal [&>button]:px-1.5"
              options={COMPARISON_METRICS.map((m) => ({
                value: m,
                label: COMPARISON_METRIC_LABELS[m],
              }))}
            />
            <ul className="flex flex-col">
              {summaries.flatMap(({ teams }) =>
                teams.map((team) => (
                  <TeamBar
                    key={team.id}
                    team={team}
                    metric={metric}
                    max={max}
                  />
                )),
              )}
            </ul>
          </>
        )}
      </CardContent>
    </Card>
  );
}

function TeamBar({
  team,
  metric,
  max,
}: {
  team: ComparisonTeam;
  metric: ComparisonMetric;
  max: number;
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
            className="grid min-h-14 grid-cols-[minmax(0,min(30%,14rem))_minmax(0,1fr)_minmax(5rem,auto)] items-center gap-3 rounded-lg px-2 py-2.5 outline-none transition-colors duration-150 ease-enterprise hover:bg-raised focus-visible:ring-2 focus-visible:ring-ring"
          >
            <span className="wrap-anywhere text-sm">{team.name}</span>
            <span className="h-2 overflow-hidden rounded-full bg-muted">
              <span
                className="data-bar block h-full rounded-full"
                style={{
                  width: `${ratio * 100}%`,
                  background: DIVISION_COLOR[team.division],
                }}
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
          <span className="font-medium">
            {team.name} ({TENANT_DIVISION_LABELS[team.division]})
          </span>
          <span>
            {kpi.projects_handled} project ({kpi.close_won}{" "}
            {REPORT_LABELS.close_won}, {kpi.close_lost}{" "}
            {REPORT_LABELS.close_lost})
          </span>
          <span className="tabular-nums">
            {kpi.pipeline_count} deal dalam pipeline
          </span>
          <span className="tabular-nums">
            {formatRupiah(kpi.pipeline_value_idr)} dan{" "}
            {formatUsd(kpi.pipeline_value_usd)}
          </span>
          <span>
            {REPORT_LABELS.win_rate} {formatMetric(kpi.win_rate, "win_rate")}
          </span>
        </TooltipContent>
      </Tooltip>
    </li>
  );
}
