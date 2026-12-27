import { formatRupiah, formatUsd } from "@shared/format";
import type {
  ReportBreakdownRow,
  ReportCertCounts,
  ReportCertRow,
  ReportSummary,
  ReportTenantBreakdownRow,
} from "@shared/types";
import { useQuery } from "@tanstack/react-query";
import { useState, useSyncExternalStore } from "react";
import { ActivityTrendChart } from "@/components/activity-trend-chart";
import { AnimatedNumber } from "@/components/animated-number";
import { AttentionCard } from "@/components/attention-card";
import { BreakdownChart } from "@/components/breakdown-chart";
import { CertRecapChart } from "@/components/cert-recap-chart";
import { Deck } from "@/components/dashboard/deck";
import { EmptyState } from "@/components/empty-state";
import { FunnelChart, FunnelTable } from "@/components/funnel-chart";
import { MonthPicker } from "@/components/month-picker";
import { PageHeader } from "@/components/page-header";
import { QueryError } from "@/components/query-error";
import { ReportCardHeader, ViewToggle } from "@/components/report-card-header";
import { TeamComparison } from "@/components/team-comparison";
import { Card, CardContent } from "@/components/ui/card";
import { Disclosure } from "@/components/ui/disclosure";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { HeatScale } from "@/components/viz";
import { useMultiTenant } from "@/hooks/use-multi-tenant";
import { useReveal } from "@/hooks/use-reveal";
import { heatStyle } from "@/lib/heat";
import { meQueryOptions } from "@/lib/me";
import { monthLabel } from "@/lib/report-month";
import { BREAKDOWN_GROUPS, STAGE_HEADERS } from "@/lib/report-stages";
import { reportQueryOptions } from "@/lib/reports";
import { teamScope, teamScopeLabel } from "@/lib/team-scope";
import { getSelected, subscribeSelection } from "@/lib/tenant-selection";
import { cn } from "@/lib/utils";
import { weekLabel } from "@/lib/week-label";

function KpiGrid({ report }: { report: ReportSummary }) {
  const { kpi, kpi_delta: delta, previous_month: previous } = report;
  const metrics = [
    ["projects_handled", "Project"],
    ["close_won", "Close Won"],
    ["close_lost", "Close Lost"],
    ["win_rate", "Win rate"],
    ["poc", "POC"],
    ["bundle", "Bundle"],
    ["pipeline_count", "Pipeline"],
  ] as const;

  return (
    <Deck label="KPI laporan">
      <dl className="grid grid-cols-3 gap-x-2 gap-y-4 @5xl/dashboard:grid-cols-7">
        {metrics.map(([key, label]) => {
          const value = kpi[key];
          const change = delta?.[key];
          const rate = key === "win_rate";
          const favorable =
            key === "close_lost" ? -1 : key === "close_won" || rate ? 1 : 0;
          const score = (change ?? 0) * favorable;
          return (
            <div
              key={key}
              className={cn(
                "flex min-w-0 flex-col gap-1 px-1",
                key === "pipeline_count" &&
                  "col-span-3 flex-row flex-wrap items-baseline gap-x-3 border-t border-border/60 pt-2 @5xl/dashboard:col-span-1 @5xl/dashboard:flex-col @5xl/dashboard:items-stretch @5xl/dashboard:border-none @5xl/dashboard:pt-0",
              )}
            >
              <dt className="text-deck-muted text-sm">
                {label}
                {key === "projects_handled" && (
                  <span className="sr-only @5xl/dashboard:not-sr-only">
                    {" "}
                    ditangani
                  </span>
                )}
              </dt>
              <dd className="font-medium text-2xl tabular-nums tracking-tight @xl/dashboard:text-[28px]">
                {value === null ? (
                  "–"
                ) : (
                  <>
                    <AnimatedNumber
                      value={rate ? Math.round(value * 100) : value}
                    />
                    {rate && "%"}
                  </>
                )}
              </dd>
              {change != null && (
                <dd
                  className={cn(
                    "text-xs tabular-nums",
                    score > 0
                      ? "text-positive"
                      : score < 0
                        ? "text-negative"
                        : "text-deck-muted",
                  )}
                >
                  {change === 0
                    ? "Tetap"
                    : (rate ? change * 100 : change).toLocaleString("id-ID", {
                        signDisplay: "exceptZero",
                        maximumFractionDigits: rate ? 1 : 0,
                      })}
                  {rate && change !== 0 ? " poin" : null}
                  <span className="sr-only"> dibanding bulan sebelumnya</span>
                </dd>
              )}
            </div>
          );
        })}
      </dl>
      <div className="mt-1 flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2 border-border/60 px-1 @5xl/dashboard:mt-4 @5xl/dashboard:border-t @5xl/dashboard:pt-3 text-xs text-deck-muted">
        {delta && previous ? (
          <span className="order-last @5xl/dashboard:order-first">
            Perubahan dibanding {monthLabel(previous)}
          </span>
        ) : null}
        <span className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <span className="sr-only @5xl/dashboard:not-sr-only">
            Nilai pipeline
          </span>
          <span className="font-medium text-foreground text-sm tabular-nums [overflow-wrap:anywhere]">
            {formatRupiah(kpi.pipeline_value_idr)}
          </span>
          <span className="font-medium text-foreground text-sm tabular-nums [overflow-wrap:anywhere]">
            {formatUsd(kpi.pipeline_value_usd)}
          </span>
        </span>
      </div>
    </Deck>
  );
}

type ChartOrTable = "chart" | "table";
const CHART_OR_TABLE: { value: ChartOrTable; label: string }[] = [
  { value: "chart", label: "Grafik" },
  { value: "table", label: "Tabel" },
];

function FunnelCard({
  funnel,
  handled,
  subtitle,
}: {
  funnel: ReportSummary["funnel"];
  handled: number;
  subtitle: string;
}) {
  const [view, setView] = useState<ChartOrTable>("chart");
  return (
    <Card className="motion-enter min-w-0 @5xl/dashboard:h-[480px] [--enter-delay:40ms]">
      <ReportCardHeader
        title="Funnel"
        subtitle={subtitle}
        actions={
          <ViewToggle
            value={view}
            onChange={setView}
            options={CHART_OR_TABLE}
            label="Tampilan Funnel"
          />
        }
      />
      <CardContent className="flex min-h-0 flex-1 flex-col overflow-y-auto">
        <div key={view} className="motion-fade flex min-h-0 flex-1 flex-col">
          {view === "chart" ? (
            <FunnelChart funnel={funnel} handled={handled} />
          ) : (
            <FunnelTable funnel={funnel} />
          )}
        </div>
      </CardContent>
    </Card>
  );
}

const BREAKDOWN_STAGE_KEYS = BREAKDOWN_GROUPS.flatMap((group) => group.keys);

/** Sel angka breakdown. `heatMax` terisi = sel stage diwarnai sebagai heatmap. */
function BreakdownCells({
  row,
  heatMax,
}: {
  row: ReportBreakdownRow;
  heatMax?: number;
}) {
  return (
    <>
      <TableCell className="text-right tabular-nums">
        {row.projects_handled}
      </TableCell>
      {BREAKDOWN_STAGE_KEYS.map((key) =>
        heatMax === undefined ? (
          <TableCell key={key} className="text-right tabular-nums">
            {row.stages[key]}
          </TableCell>
        ) : (
          <TableCell key={key} className="p-px">
            <div
              className="motion-fade rounded-sm px-2 py-1.5 text-center tabular-nums"
              style={heatStyle(row.stages[key], heatMax)}
            >
              {row.stages[key]}
            </div>
          </TableCell>
        ),
      )}
    </>
  );
}

/**
 * Tabel breakdown per TPS. `heat` = sel stage diwarnai (heatmap stage).
 * `showTotal` false di Dashboard Saya (isinya hanya satu TPS).
 */
function BreakdownTable({
  rows,
  total,
  heat = false,
  showTotal,
}: {
  rows: ReportTenantBreakdownRow[];
  total: ReportBreakdownRow;
  heat?: boolean;
  showTotal: boolean;
}) {
  const heatMax = heat
    ? Math.max(
        0,
        ...rows.flatMap((row) =>
          BREAKDOWN_STAGE_KEYS.map((key) => row.stages[key]),
        ),
      )
    : undefined;
  return (
    <div className="flex flex-col gap-3">
      <div className="overflow-x-auto">
        <BreakdownTableInner
          rows={rows}
          total={total}
          heatMax={heatMax}
          showTotal={showTotal}
        />
      </div>
      {heatMax !== undefined ? (
        <HeatScale
          max={heatMax}
          caption="Makin gelap = makin banyak project di stage itu"
        />
      ) : null}
    </div>
  );
}

function BreakdownTableInner({
  rows,
  total,
  heatMax,
  showTotal,
}: {
  rows: ReportTenantBreakdownRow[];
  total: ReportBreakdownRow;
  heatMax?: number;
  showTotal: boolean;
}) {
  const multiTenant = useMultiTenant();
  return (
    <Table>
      <TableHeader>
        <TableRow>
          {multiTenant ? <TableHead rowSpan={2}>Tim</TableHead> : null}
          <TableHead rowSpan={2}>Nama</TableHead>
          <TableHead rowSpan={2} className="text-right">
            Projects Handled
          </TableHead>
          {BREAKDOWN_GROUPS.map((group) => (
            <TableHead
              key={group.label}
              colSpan={group.keys.length}
              className="text-center"
            >
              {group.label}
            </TableHead>
          ))}
        </TableRow>
        <TableRow>
          {BREAKDOWN_STAGE_KEYS.map((key) => (
            <TableHead
              key={key}
              className={cn(
                "whitespace-nowrap",
                heatMax === undefined ? "text-right" : "text-center",
              )}
            >
              {STAGE_HEADERS[key]}
            </TableHead>
          ))}
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((row) => (
          <TableRow key={`${row.tenant.id}:${row.personnel.id}`}>
            {multiTenant ? (
              <TableCell className="whitespace-nowrap">
                {row.tenant.name}
              </TableCell>
            ) : null}
            <TableCell className="whitespace-nowrap">
              {row.personnel.short_name}
              {!row.personnel.active ? (
                <span className="ml-1 text-muted-foreground text-xs">
                  (nonaktif)
                </span>
              ) : !row.personnel.active_member ? (
                <span className="ml-1 text-muted-foreground text-xs">
                  bukan anggota aktif
                </span>
              ) : null}
            </TableCell>
            <BreakdownCells row={row} heatMax={heatMax} />
          </TableRow>
        ))}
      </TableBody>
      {showTotal ? (
        <TableFooter>
          <TableRow>
            <TableCell className="font-medium" colSpan={multiTenant ? 2 : 1}>
              Total
            </TableCell>
            <BreakdownCells row={total} />
          </TableRow>
        </TableFooter>
      ) : null}
    </Table>
  );
}

type BreakdownView = "chart" | "heatmap" | "table";
const BREAKDOWN_VIEWS: { value: BreakdownView; label: string }[] = [
  { value: "chart", label: "Grafik" },
  { value: "heatmap", label: "Heatmap" },
  { value: "table", label: "Tabel" },
];

function BreakdownCard({
  breakdown,
  scoped,
  subtitle,
}: {
  breakdown: ReportSummary["breakdown"];
  scoped: boolean;
  subtitle: string;
}) {
  const [view, setView] = useState<BreakdownView>("chart");
  const { revealed, revealProps } = useReveal<HTMLDivElement>();
  return (
    <Card className="motion-reveal min-w-0" {...revealProps}>
      <ReportCardHeader
        title={scoped ? "Rincian project" : "Rincian per anggota"}
        subtitle={subtitle}
        actions={
          <ViewToggle
            value={view}
            onChange={setView}
            options={BREAKDOWN_VIEWS}
            label="Tampilan rincian project"
          />
        }
      />
      <CardContent key={view} className="motion-fade">
        {view === "chart" ? (
          // Dipasang ulang saat terlihat, supaya animasi batang Recharts
          // berjalan ketika kartu di-scroll ke layar.
          <BreakdownChart key={String(revealed)} rows={breakdown.rows} />
        ) : (
          <BreakdownTable
            rows={breakdown.rows}
            total={breakdown.total}
            heat={view === "heatmap"}
            showTotal={!scoped}
          />
        )}
      </CardContent>
    </Card>
  );
}

function ProductivityCard({
  productivity,
  scoped,
}: {
  productivity: ReportSummary["productivity"];
  scoped: boolean;
}) {
  const { revealed, revealProps } = useReveal<HTMLDivElement>();
  return (
    <Card className="motion-reveal min-w-0" {...revealProps}>
      <ReportCardHeader
        title="Produktivitas"
        subtitle={
          scoped ? "Aktivitas saya per minggu" : "Aktivitas tim per minggu"
        }
      />
      <CardContent className="flex flex-col gap-4">
        <ActivityTrendChart
          key={String(revealed)}
          productivity={productivity}
        />
        {!scoped && productivity.series.length > 1 ? (
          <Disclosure label={`Rincian ${productivity.series.length} anggota`}>
            <ProductivityHeatmap productivity={productivity} />
          </Disclosure>
        ) : (
          <ProductivityHeatmap productivity={productivity} />
        )}
      </CardContent>
    </Card>
  );
}

/** Heatmap aktivitas per TPS per minggu, pelengkap grafik produktivitas. */
function ProductivityHeatmap({
  productivity,
}: {
  productivity: ReportSummary["productivity"];
}) {
  const max = Math.max(
    0,
    ...productivity.series.flatMap((series) => series.counts),
  );
  // Kolom TPS tetap terlihat saat tabel di-scroll horizontal (mode "Semua").
  const sticky = "table-sticky sticky left-0 z-10";
  return (
    <div className="flex flex-col gap-3">
      {/* Permukaan padat: kolom sticky harus padat, sel lain ikut warnanya. */}
      <div className="table-surface overflow-hidden rounded-xl">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className={sticky}>Nama</TableHead>
              {productivity.weeks.map((week) => (
                <TableHead
                  key={week.start}
                  className="text-center whitespace-nowrap"
                >
                  {weekLabel(week)}
                </TableHead>
              ))}
              <TableHead className="text-right">Total</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {productivity.series.map((series) => (
              <TableRow key={series.personnel_id}>
                <TableCell className={cn(sticky, "whitespace-nowrap")}>
                  {series.short_name}
                </TableCell>
                {series.counts.map((count, index) => (
                  <TableCell
                    key={productivity.weeks[index]?.start ?? index}
                    className="p-px"
                  >
                    <div
                      className="motion-fade rounded-sm px-2 py-1.5 text-center tabular-nums"
                      style={heatStyle(count, max)}
                    >
                      {count}
                    </div>
                  </TableCell>
                ))}
                <TableCell className="text-right font-semibold tabular-nums">
                  {series.counts.reduce((sum, count) => sum + count, 0)}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      <HeatScale max={max} caption="Aktivitas per minggu" />
    </div>
  );
}

function CertRecapCard({
  recap,
  scoped,
}: {
  recap: ReportSummary["cert_recap"];
  scoped: boolean;
}) {
  const [view, setView] = useState<ChartOrTable>("chart");
  const { revealProps } = useReveal<HTMLDivElement>();
  return (
    <Card className="motion-reveal min-w-0" {...revealProps}>
      <ReportCardHeader
        title="Pelatihan dan sertifikasi"
        actions={
          <ViewToggle
            value={view}
            onChange={setView}
            options={CHART_OR_TABLE}
            label="Tampilan pelatihan dan sertifikasi"
          />
        }
      />
      <CardContent key={view} className="motion-fade">
        {view === "chart" ? (
          <CertRecapChart rows={recap.rows} total={recap.total} />
        ) : (
          <CertTable
            rows={recap.rows}
            total={recap.total}
            showTotal={!scoped}
          />
        )}
      </CardContent>
    </Card>
  );
}

/** `showTotal` false di Dashboard Saya (isinya hanya satu TPS). */
function CertTable({
  rows,
  total,
  showTotal,
}: {
  rows: ReportCertRow[];
  total: ReportCertCounts;
  showTotal: boolean;
}) {
  const keys = [
    "training",
    "certification",
    "training_planned",
    "training_done",
    "certification_planned",
    "certification_passed",
    "certification_failed",
    "ongoing",
  ] as const;
  const labels: Record<(typeof keys)[number], string> = {
    training: "Training",
    certification: "Certification",
    training_planned: "Training Planned",
    training_done: "Training Done",
    certification_planned: "Certification Planned",
    certification_passed: "Certification Passed",
    certification_failed: "Certification Failed",
    ongoing: "Ongoing",
  };
  const multiTenant = useMultiTenant();
  return (
    <div className="overflow-x-auto">
      <Table>
        <TableHeader>
          <TableRow>
            {multiTenant ? <TableHead>Tim</TableHead> : null}
            <TableHead>Nama</TableHead>
            {keys.map((key) => (
              <TableHead key={key} className="text-right whitespace-nowrap">
                {labels[key]}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((row) => (
            <TableRow key={row.personnel.id}>
              {multiTenant ? (
                <TableCell className="whitespace-nowrap">
                  {row.tenants.map((tenant) => tenant.name).join(", ") || "—"}
                </TableCell>
              ) : null}
              <TableCell>{row.personnel.short_name}</TableCell>
              {keys.map((key) => (
                <TableCell key={key} className="text-right tabular-nums">
                  {row[key]}
                </TableCell>
              ))}
            </TableRow>
          ))}
        </TableBody>
        {showTotal ? (
          <TableFooter>
            <TableRow>
              <TableCell className="font-medium" colSpan={multiTenant ? 2 : 1}>
                Total
              </TableCell>
              {keys.map((key) => (
                <TableCell key={key} className="text-right tabular-nums">
                  {total[key]}
                </TableCell>
              ))}
            </TableRow>
          </TableFooter>
        ) : null}
      </Table>
    </div>
  );
}

/**
 * Management View (tanpa `tps`) dan Dashboard Saya (dengan `tps` = actor). Bulan
 * dipilih lewat `month` di URL. Angka dari `GET /api/reports/summary`.
 */
export function ReportView({
  title,
  description,
  month,
  tps,
  onMonthChange,
  embedded = false,
}: {
  title: string;
  description: string;
  month: string;
  tps?: string;
  onMonthChange: (month: string) => void;
  /** Di dalam halaman Dashboard (tab Laporan lengkap): judul dan bulan dari halaman induk. */
  embedded?: boolean;
}) {
  // Dashboard Saya (tps terisi) vs Management View.
  const scoped = tps !== undefined;
  const multiTenant = useMultiTenant();
  const query = useQuery(reportQueryOptions(month, tps));
  const report = query.data;
  const access = useQuery(meQueryOptions).data?.tenants.access ?? [];
  const selected = useSyncExternalStore(
    subscribeSelection,
    getSelected,
    getSelected,
  );
  const teamLabel = teamScopeLabel(teamScope(access, selected));
  const isEmpty =
    report !== undefined &&
    !Object.values(report.kpi).some(Boolean) &&
    !Object.values(report.kpi_delta ?? {}).some(Boolean) &&
    report.cert_recap.total.training + report.cert_recap.total.certification ===
      0 &&
    report.productivity.series.every((series) =>
      series.counts.every((count) => count === 0),
    );

  return (
    <div className="@container/dashboard flex flex-col gap-5">
      {embedded ? null : (
        <div className="flex flex-wrap items-end justify-between gap-4">
          <PageHeader
            title={title}
            description={[description, teamLabel].filter(Boolean).join(", ")}
          />
          <MonthPicker
            value={month}
            onChange={onMonthChange}
            className="w-full sm:w-auto"
          />
        </div>
      )}

      {query.isError ? (
        <QueryError error={query.error} onRetry={() => void query.refetch()} />
      ) : null}
      {query.isPending ? (
        <div className="flex flex-col gap-5">
          <Skeleton className="h-96 rounded-2xl @xl/dashboard:h-64 @5xl/dashboard:h-44" />
          <div className="grid gap-5 @5xl/dashboard:grid-cols-2">
            <Skeleton className="h-[480px] rounded-xl" />
            <Skeleton className="h-[480px] rounded-xl" />
          </div>
        </div>
      ) : null}

      {report ? (
        <div
          className="motion-dim flex flex-col gap-5"
          aria-busy={query.isPlaceholderData}
        >
          {query.isPlaceholderData && (
            <p role="status" className="text-sm text-muted-foreground">
              Memuat {monthLabel(month)}. Data yang terlihat masih untuk{" "}
              {monthLabel(report.month)}.
            </p>
          )}
          {isEmpty ? (
            <EmptyState
              title="Belum ada data di periode ini."
              description="Pilih periode lain untuk melihat laporan."
            />
          ) : null}

          {isEmpty ? (
            Object.values(report.attention).some(
              (items) => items.length > 0,
            ) && <AttentionCard attention={report.attention} tps={tps} />
          ) : (
            <>
              <div id="ringkasan" className="scroll-mt-24">
                <KpiGrid report={report} />
              </div>

              <div className="grid gap-5 @5xl/dashboard:grid-cols-2">
                <div id="tindakan" className="min-w-0 scroll-mt-24">
                  <AttentionCard attention={report.attention} tps={tps} />
                </div>
                <div id="funnel" className="min-w-0 scroll-mt-24">
                  <FunnelCard
                    funnel={report.funnel}
                    handled={report.kpi.projects_handled}
                    subtitle="Project yang pernah mencapai setiap stage"
                  />
                </div>
              </div>
              {multiTenant && report.by_tenant ? (
                <div id="tim" className="min-w-0 scroll-mt-24">
                  <TeamComparison rows={report.by_tenant} />
                </div>
              ) : null}
              <div id="rincian" className="scroll-mt-24">
                <BreakdownCard
                  breakdown={report.breakdown}
                  scoped={scoped}
                  subtitle={
                    scoped
                      ? "Project yang saya tangani"
                      : "Project yang ditangani tiap orang"
                  }
                />
              </div>
              <div id="produktivitas" className="scroll-mt-24">
                <ProductivityCard
                  productivity={report.productivity}
                  scoped={scoped}
                />
              </div>
              <div id="sertifikasi" className="scroll-mt-24">
                <CertRecapCard recap={report.cert_recap} scoped={scoped} />
              </div>
            </>
          )}
        </div>
      ) : null}
    </div>
  );
}
