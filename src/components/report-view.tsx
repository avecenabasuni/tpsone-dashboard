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
import { AttentionCard } from "@/components/attention-card";
import { BreakdownChart } from "@/components/breakdown-chart";
import { CertRecapChart, RECAP_LABELS } from "@/components/cert-recap-chart";
import { Deck } from "@/components/dashboard/deck";
import { EmptyState } from "@/components/empty-state";
import { FunnelChart, FunnelTable } from "@/components/funnel-chart";
import { MonthPicker } from "@/components/month-picker";
import { PageHeader } from "@/components/page-header";
import { PersonalReport } from "@/components/personal-report";
import { PersonalTrend } from "@/components/personal-trend";
import { QueryError } from "@/components/query-error";
import { ReportCardHeader, ViewToggle } from "@/components/report-card-header";
import { ReportNumber } from "@/components/report-number";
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
import { heatStyle } from "@/lib/heat";
import { meQueryOptions } from "@/lib/me";
import { monthLabel } from "@/lib/report-month";
import { BREAKDOWN_GROUPS, STAGE_HEADERS } from "@/lib/report-stages";
import { reportQueryOptions } from "@/lib/reports";
import { teamScope, teamScopeLabel } from "@/lib/team-scope";
import { getSelected, subscribeSelection } from "@/lib/tenant-selection";
import { cn } from "@/lib/utils";
import { weekLabel } from "@/lib/week-label";

function KpiGrid({
  report,
  loadingMonth,
}: {
  report: ReportSummary;
  loadingMonth?: string;
}) {
  const { kpi, kpi_delta: delta, previous_month: previous } = report;
  const metrics = [
    ["projects_handled", "Project Ditangani"],
    ["pipeline_count", "Pipeline Aktif"],
    ["close_won", "Close Won"],
    ["close_lost", "Close Lost"],
    ["win_rate", "Win Rate"],
    ["poc", "POC"],
    ["bundle", "Project Bundling"],
  ] as const;

  return (
    <Deck label="KPI Laporan">
      <dl className="grid min-w-0 grid-cols-2 gap-x-4 gap-y-5 @min-[900px]/dashboard:grid-cols-[39%_repeat(3,minmax(0,1fr))] @min-[900px]/dashboard:gap-x-0">
        {metrics.map(([key, label]) => {
          const primary = key === "projects_handled";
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
                "flex min-w-0 flex-col justify-center gap-1",
                primary
                  ? "col-span-2 @min-[900px]/dashboard:col-span-1 @min-[900px]/dashboard:row-span-2 @min-[900px]/dashboard:pr-6"
                  : "@min-[900px]/dashboard:px-4",
              )}
            >
              <dt
                className={
                  primary ? "text-lg font-semibold" : "text-sm text-deck-muted"
                }
              >
                {label}
              </dt>
              <dd
                className={cn(
                  "font-semibold tabular-nums tracking-tight [overflow-wrap:anywhere]",
                  primary
                    ? "text-[clamp(2rem,5cqi,3rem)]"
                    : "text-2xl @xl/dashboard:text-[28px]",
                )}
              >
                {value === null ? (
                  "–"
                ) : (
                  <>
                    <ReportNumber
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
                    ? "Tidak berubah"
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
      <div className="mt-3 flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 @min-[900px]/dashboard:mt-5 text-sm text-deck-muted">
        {loadingMonth ? (
          <span role="status" className="order-last @5xl/dashboard:order-first">
            Data {monthLabel(report.month)}. Memuat {monthLabel(loadingMonth)}…
          </span>
        ) : delta && previous ? (
          <span className="order-last @5xl/dashboard:order-first">
            Perubahan dibanding {monthLabel(previous)}
          </span>
        ) : null}
        <span className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <span>Nilai project yang masih aktif hari ini</span>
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
    <Card className="min-w-0 @5xl/dashboard:h-[480px]">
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
              className="rounded-sm px-2 py-1.5 text-center tabular-nums"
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
  personal,
}: {
  personal: boolean;
  breakdown: ReportSummary["breakdown"];
  scoped: boolean;
  subtitle: string;
}) {
  const [view, setView] = useState<BreakdownView>("chart");
  return (
    <Card className="min-w-0">
      <ReportCardHeader
        title={
          personal && breakdown.rows.length > 1
            ? "Rincian Project per Tim"
            : scoped
              ? "Rincian Project"
              : "Rincian per Anggota"
        }
        subtitle={subtitle}
        actions={
          <ViewToggle
            value={view}
            onChange={setView}
            options={BREAKDOWN_VIEWS}
            label="Tampilan Rincian Project"
          />
        }
      />
      <CardContent key={view} className="motion-fade">
        {view === "chart" ? (
          <BreakdownChart rows={breakdown.rows} />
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
  personal,
  month,
}: {
  personal: boolean;
  month: string;
  productivity: ReportSummary["productivity"];
  scoped: boolean;
}) {
  const [view, setView] = useState<ChartOrTable>("chart");
  const total = productivity.series.reduce(
    (sum, row) => sum + row.counts.reduce((a, b) => a + b, 0),
    0,
  );
  const period =
    month === "ALL"
      ? `dalam ${productivity.weeks.length} minggu terakhir`
      : `pada ${monthLabel(month)}`;
  return (
    <Card className="min-w-0">
      <ReportCardHeader
        title="Produktivitas"
        subtitle={
          personal
            ? `${total.toLocaleString("id-ID")} aktivitas ${period}`
            : scoped
              ? "Aktivitas per Minggu"
              : "Aktivitas Tim per Minggu"
        }
        actions={
          personal && (
            <ViewToggle
              label="Tampilan Produktivitas"
              value={view}
              onChange={setView}
              options={CHART_OR_TABLE}
            />
          )
        }
      />
      <CardContent className="flex flex-col gap-4">
        {(!personal || view === "chart") && (
          <ActivityTrendChart productivity={productivity} />
        )}
        {personal && view === "chart" ? null : !scoped &&
          productivity.series.length > 1 ? (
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
      <div className="flex flex-col gap-2 sm:hidden">
        {productivity.series.map((series) => (
          <details
            key={series.personnel_id}
            className="rounded-xl bg-raised p-3"
          >
            <summary className="min-h-11 cursor-pointer py-2.5 font-medium text-sm text-primary">
              <span>{series.short_name}</span>
              <span className="float-right tabular-nums">
                Total {series.counts.reduce((sum, count) => sum + count, 0)}
              </span>
            </summary>
            <dl className="mt-3 grid grid-cols-2 gap-2 text-sm">
              {series.counts.map((count, index) => (
                <div
                  key={productivity.weeks[index]?.start ?? index}
                  className="flex justify-between gap-2"
                >
                  <dt>
                    {productivity.weeks[index]
                      ? weekLabel(productivity.weeks[index])
                      : index + 1}
                  </dt>
                  <dd className="tabular-nums">{count}</dd>
                </div>
              ))}
            </dl>
          </details>
        ))}
      </div>
      <div className="table-surface hidden overflow-hidden rounded-xl sm:block">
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
                      className="rounded-sm px-2 py-1.5 text-center tabular-nums"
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
      <div className="hidden sm:block">
        <HeatScale max={max} caption="Aktivitas per Minggu" />
      </div>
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
  return (
    <Card className="min-w-0">
      <ReportCardHeader
        title="Pelatihan dan Sertifikasi"
        actions={
          <ViewToggle
            value={view}
            onChange={setView}
            options={CHART_OR_TABLE}
            label="Tampilan Pelatihan dan Sertifikasi"
          />
        }
      />
      <CardContent key={view} className="motion-fade">
        {view === "chart" ? (
          <CertRecapChart
            scoped={scoped}
            rows={recap.rows}
            total={recap.total}
          />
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
                {RECAP_LABELS[key]}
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
  queue,
  onQueueChange,
  embedded = false,
}: {
  title: string;
  description: string;
  month: string;
  tps?: string;
  onMonthChange: (month: string) => void;
  queue?: "stale" | "poc" | "certs";
  onQueueChange?: (queue: "stale" | "poc" | "certs" | undefined) => void;
  /** Di dalam halaman Dashboard (tab Laporan lengkap): judul dan bulan dari halaman induk. */
  embedded?: boolean;
}) {
  // Dashboard Saya (tps terisi) vs Management View.
  const scoped = tps !== undefined;
  const personal = scoped && !embedded;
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
    <div className="@container/dashboard page-stack">
      {embedded ? null : (
        <div className="flex flex-wrap items-end justify-between gap-4">
          <PageHeader
            title={title}
            description={
              personal
                ? undefined
                : [description, teamLabel].filter(Boolean).join(", ")
            }
          />
          <MonthPicker
            personal={personal}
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
        <div
          role="status"
          className="flex flex-col gap-4 @min-[900px]/dashboard:gap-6"
        >
          <span className="sr-only">Memuat laporan…</span>
          <Skeleton className="h-96 rounded-2xl @xl/dashboard:h-64 @5xl/dashboard:h-64" />
          <div className="grid gap-4 @min-[900px]/dashboard:grid-cols-2 @min-[900px]/dashboard:gap-6">
            <Skeleton className="h-[480px] rounded-xl" />
            <Skeleton className="h-[480px] rounded-xl" />
          </div>
        </div>
      ) : null}

      {report ? (
        <div
          className={
            personal
              ? "page-stack"
              : "flex flex-col gap-4 @min-[900px]/dashboard:gap-6"
          }
        >
          {(isEmpty || personal) && query.isPlaceholderData && (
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
            <>
              {Object.values(report.attention).some(
                (items) => items.length > 0,
              ) && (
                <AttentionCard
                  attention={report.attention}
                  tps={tps}
                  queue={queue}
                  onQueueChange={onQueueChange}
                />
              )}
              {personal &&
                report.trend?.some(({ kpi }) => kpi.projects_handled > 0) && (
                  <PersonalTrend trend={report.trend} />
                )}
            </>
          ) : personal ? (
            <PersonalReport
              report={report}
              tps={tps}
              queue={queue}
              onQueueChange={(value) => onQueueChange?.(value)}
              attention={
                <AttentionCard
                  attention={report.attention}
                  tps={tps}
                  queue={queue}
                  onQueueChange={onQueueChange}
                />
              }
              funnel={
                <>
                  <dl className="flex flex-wrap gap-x-6 gap-y-2 text-sm">
                    <div className="flex gap-2">
                      <dt>Close Lost</dt>
                      <dd className="font-semibold">{report.kpi.close_lost}</dd>
                    </div>
                    <div className="flex gap-2">
                      <dt>Project Bundling</dt>
                      <dd className="font-semibold">{report.kpi.bundle}</dd>
                    </div>
                  </dl>
                  <FunnelCard
                    funnel={report.funnel}
                    handled={report.kpi.projects_handled}
                    subtitle="Project yang pernah mencapai setiap stage"
                  />
                </>
              }
              breakdown={
                <BreakdownCard
                  personal
                  scoped
                  breakdown={report.breakdown}
                  subtitle="Project yang saya tangani"
                />
              }
              comparison={
                multiTenant &&
                report.by_tenant &&
                report.by_tenant.length > 1 ? (
                  <TeamComparison rows={report.by_tenant} />
                ) : null
              }
              productivity={
                <ProductivityHeatmap productivity={report.productivity} />
              }
              certificates={<CertRecapCard recap={report.cert_recap} scoped />}
            />
          ) : (
            <>
              <div id="ringkasan" className="scroll-mt-24">
                <KpiGrid
                  report={report}
                  loadingMonth={query.isPlaceholderData ? month : undefined}
                />
              </div>

              <div className="grid gap-4 @min-[900px]/dashboard:grid-cols-2 @min-[900px]/dashboard:gap-6">
                <div id="tindakan" className="min-w-0 scroll-mt-24">
                  <AttentionCard
                    attention={report.attention}
                    tps={tps}
                    queue={queue}
                    onQueueChange={onQueueChange}
                  />
                </div>
                <div id="funnel" className="min-w-0 scroll-mt-24">
                  <FunnelCard
                    funnel={report.funnel}
                    handled={report.kpi.projects_handled}
                    subtitle="Project yang pernah mencapai setiap stage"
                  />
                </div>
              </div>
              {!personal && multiTenant && report.by_tenant ? (
                <div id="tim" className="min-w-0 scroll-mt-24">
                  <TeamComparison rows={report.by_tenant} />
                </div>
              ) : null}
              <div id="rincian" className="scroll-mt-24">
                <BreakdownCard
                  personal={personal}
                  breakdown={report.breakdown}
                  scoped={scoped}
                  subtitle={
                    scoped
                      ? "Project yang saya tangani"
                      : "Project yang ditangani tiap orang"
                  }
                />
              </div>
              {!personal && (
                <div id="produktivitas" className="scroll-mt-24">
                  <ProductivityCard
                    personal={false}
                    month={report.month}
                    productivity={report.productivity}
                    scoped={scoped}
                  />
                </div>
              )}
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
