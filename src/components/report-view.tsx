import { Link } from "@tanstack/react-router";
import {
  Activity,
  FlaskConical,
  Layers,
  TrendingDown,
  TrendingUp,
} from "lucide-react";
import { DataPopover } from "@/components/charts/data-popup";
import { MetricLabel, metricTarget, ReportScope } from "./report-drilldown";
import "./dashboard/data-motion.css";
import { formatRupiah, formatUsd } from "@shared/format";
import type {
  ReportBreakdownRow,
  ReportCertCounts,
  ReportCertRow,
  ReportSummary,
  ReportTenantBreakdownRow,
} from "@shared/types";
import { useQuery } from "@tanstack/react-query";
import { memo, useState } from "react";
import { ActivityTrendChart } from "@/components/activity-trend-chart";
import { AttentionCard } from "@/components/attention-card";
import { BreakdownChart } from "@/components/breakdown-chart";
import { CertRecapChart, RECAP_LABELS } from "@/components/cert-recap-chart";
import { SummarySkeleton } from "@/components/dashboard/dashboard-skeleton";
import { SummaryPanel } from "@/components/dashboard/summary-panel";
import { EmptyState } from "@/components/empty-state";
import {
  FunnelChart,
  FunnelTable,
  TeamFunnelChart,
} from "@/components/funnel-chart";
import { ListPagination, PagedResults } from "@/components/list-pagination";
import { MonthPicker } from "@/components/month-picker";
import { PageHeader } from "@/components/page-header";
import { PersonalReport } from "@/components/personal-report";
import { PersonalTrend } from "@/components/personal-trend";
import { QueryError } from "@/components/query-error";
import { ReportCardHeader, ViewToggle } from "@/components/report-card-header";
import { ReportNumber } from "@/components/report-number";
import { TeamComparison } from "@/components/team-comparison";
import { Card, CardContent } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Popover, PopoverTrigger } from "@/components/ui/popover";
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
import { useReportTeams } from "@/hooks/use-report-teams";
import { REPORT_LABELS } from "@/lib/dashboard-labels";
import { heatStyle } from "@/lib/heat";
import { formatCompactMoney } from "@/lib/insights";
import { monthLabel, reportLoadingText } from "@/lib/report-month";
import { BREAKDOWN_GROUPS, STAGE_HEADERS } from "@/lib/report-stages";
import { reportQueryOptions } from "@/lib/reports";
import { teamScope, teamScopeLabel } from "@/lib/team-scope";
import { cn } from "@/lib/utils";
import { weekLabel } from "@/lib/week-label";

function ProjectTrend({ trend }: { trend: ReportSummary["trend"] }) {
  if (!trend || trend.length < 2) return null;
  const counts = trend.map(({ kpi }) => kpi.projects_handled);
  const low = Math.min(...counts);
  const range = Math.max(...counts) - low;
  const points = counts.map((count, i) => [
    6 + (120 * i) / (counts.length - 1),
    range ? 44 - ((count - low) / range) * 36 : 26,
  ]);
  const lastPoint = points.at(-1);
  if (!lastPoint) return null;
  const line = points.map((point) => point.join(",")).join(" ");
  return (
    <figure className="motion-fade w-[34%] max-w-40 shrink-0 text-primary">
      <svg viewBox="0 0 132 54" className="w-full" aria-hidden>
        <polygon
          points={"6,52 " + line + " 126,52"}
          fill="currentColor"
          opacity=".08"
        />
        <polyline
          points={line}
          fill="none"
          stroke="currentColor"
          strokeWidth="2.5"
          strokeLinejoin="round"
          strokeLinecap="round"
        />
        <circle
          cx="126"
          cy={lastPoint[1]}
          r="6"
          fill="currentColor"
          opacity=".16"
        />
        <circle cx="126" cy={lastPoint[1]} r="3" fill="currentColor" />
      </svg>
      <figcaption className="text-right text-xs text-deck-muted">
        Tren {trend.length} bulan
        <span className="sr-only">
          {trend
            .map(
              ({ month, kpi }) =>
                monthLabel(month) + ": " + kpi.projects_handled,
            )
            .join(", ")}
        </span>
      </figcaption>
    </figure>
  );
}

const ReportSummaryPanel = memo(function ReportSummaryPanel({
  report,
  loadingMonth,
}: {
  report: ReportSummary;
  loadingMonth?: string;
}) {
  const { kpi, kpi_delta: delta, previous_month: previous } = report;
  const [view, setView] = useState<ChartOrTable>("chart");
  const change = delta?.projects_handled;
  const closed = kpi.close_won + kpi.close_lost;
  const metrics = [
    "poc",
    "bundle",
    "pipeline_count",
    "win_rate",
    "close_won",
    "close_lost",
  ] as const;

  return (
    <SummaryPanel
      id="ringkasan"
      label="KPI Laporan"
      className="scroll-mt-24"
      chart={
        <div id="funnel" className="flex min-w-0 scroll-mt-24 flex-col gap-3">
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-lg font-semibold">Funnel</h2>
              <ViewToggle
                value={view}
                onChange={setView}
                options={CHART_OR_TABLE}
                label="Tampilan Funnel"
              />
            </div>
            <p className="mt-1 text-sm text-deck-muted">
              Jumlah project yang mencapai setiap stage
            </p>
          </div>
          <div key={view} className="motion-fade flex min-w-0 flex-1 flex-col">
            {view === "chart" ? (
              <TeamFunnelChart report={report} />
            ) : (
              <FunnelTable report={report} />
            )}
          </div>
        </div>
      }
    >
      <div className="flex flex-1 min-w-0 flex-col justify-between gap-4 p-1.5">
        <div
          className={cn(
            metricTarget,
            "flex items-center justify-between gap-2 bg-gradient-to-bl from-primary/10 via-transparent to-transparent py-2",
          )}
        >
          <div className="min-w-0">
            <h2 className="text-lg font-semibold">
              <MetricLabel metric="projects_handled" report={report} />
            </h2>
            <p
              key={kpi.projects_handled}
              className="metric-value mt-3 text-[clamp(2.375rem,5cqi,3rem)] font-bold leading-tight tabular-nums tracking-tight"
            >
              <ReportNumber value={kpi.projects_handled} />
            </p>
            {loadingMonth ? (
              <p role="status" className="mt-1 text-sm text-deck-muted">
                {reportLoadingText(report.month, loadingMonth)}
              </p>
            ) : change != null && previous ? (
              <p
                className={cn(
                  "mt-1 flex items-center gap-1.5 text-sm font-medium tabular-nums",
                  change > 0 ? "text-positive" : "text-deck-muted",
                )}
              >
                {change !== 0 &&
                  (change > 0 ? (
                    <TrendingUp aria-hidden className="size-4 shrink-0" />
                  ) : (
                    <TrendingDown aria-hidden className="size-4 shrink-0" />
                  ))}
                {change === 0
                  ? "Tidak berubah"
                  : (change > 0 ? "Naik " : "Turun ") +
                    Math.abs(change).toLocaleString("id-ID")}{" "}
                dari {monthLabel(previous)}
              </p>
            ) : null}
          </div>
          <ProjectTrend key={report.month} trend={report.trend} />
        </div>
        <dl className="grid grid-cols-2 gap-x-5 gap-y-4 text-sm">
          {metrics.map((key) => {
            const value = kpi[key];
            const rate = key === "win_rate";
            const Icon =
              key === "poc"
                ? FlaskConical
                : key === "bundle"
                  ? Layers
                  : key === "pipeline_count"
                    ? Activity
                    : null;
            const diff = delta?.[key];
            const score =
              (diff ?? 0) *
              (key === "close_lost" ? -1 : key === "close_won" || rate ? 1 : 0);
            return (
              <div
                key={key}
                className={cn(
                  metricTarget,
                  "row-span-2 grid grid-rows-subgrid gap-y-1 min-w-0",
                )}
              >
                <dt
                  className={cn(
                    "flex items-center gap-1.5 text-deck-muted",
                    key === "close_won" && "text-positive",
                    key === "close_lost" && "text-negative",
                  )}
                >
                  {Icon && (
                    <Icon
                      aria-hidden
                      className="hidden @lg/dashboard:block size-4 shrink-0 text-primary"
                    />
                  )}
                  <MetricLabel metric={key} report={report} />
                </dt>
                <dd className="flex flex-wrap items-center gap-x-2 tabular-nums">
                  <span
                    key={rate ? key : value}
                    className={cn(
                      "metric-value font-semibold",
                      rate
                        ? "relative inline-grid size-16 place-items-center text-base"
                        : "text-xl @xl/dashboard:text-2xl",
                    )}
                  >
                    {rate && (
                      <svg
                        aria-hidden
                        viewBox="0 0 64 64"
                        className="absolute inset-0 size-full -rotate-90 text-primary"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="4"
                      >
                        <circle cx="32" cy="32" r="29" opacity=".12" />
                        {value != null && (
                          <circle
                            cx="32"
                            cy="32"
                            r="29"
                            pathLength="100"
                            strokeDasharray="100"
                            strokeDashoffset={100 * (1 - value)}
                            className="motion-safe:transition-[stroke-dashoffset] motion-safe:duration-500"
                          />
                        )}
                      </svg>
                    )}
                    {value == null ? (
                      "–"
                    ) : rate ? (
                      <ReportNumber value={value} format={formatWinRate} />
                    ) : (
                      <ReportNumber value={value} />
                    )}
                  </span>
                  {diff != null && diff !== 0 && previous && (
                    <span
                      className={cn(
                        "text-xs",
                        score > 0
                          ? "text-positive"
                          : score < 0
                            ? "text-negative"
                            : "text-deck-muted",
                      )}
                    >
                      <span className="sr-only">
                        Perubahan dari {monthLabel(previous)}{" "}
                      </span>
                      {(rate ? diff * 100 : diff).toLocaleString("id-ID", {
                        signDisplay: "exceptZero",
                        maximumFractionDigits: rate ? 1 : 0,
                      })}
                      {rate && " poin"}
                    </span>
                  )}
                </dd>
              </div>
            );
          })}
        </dl>
        {closed > 0 && (
          <div
            aria-hidden
            className="-mt-2 flex h-1.5 overflow-hidden rounded-full"
          >
            <div
              className="bg-current text-positive motion-safe:transition-[width] motion-safe:duration-500"
              style={{ width: (100 * kpi.close_won) / closed + "%" }}
            />
            <div className="flex-1 bg-current text-negative" />
          </div>
        )}
        <div className="rounded-xl bg-primary/[0.055] px-4 py-3 text-sm text-deck-muted">
          Nilai Pipeline Aktif Hari Ini
          <div className="mt-1 flex flex-wrap items-baseline gap-x-4 gap-y-1 font-medium text-foreground tabular-nums [overflow-wrap:anywhere]">
            <Popover>
              <PopoverTrigger className="control-focus flex flex-wrap gap-x-4 rounded text-left text-lg font-semibold underline decoration-dotted underline-offset-4">
                <span className="sr-only">Lihat nilai lengkap pipeline</span>
                <span>{formatCompactMoney(kpi.pipeline_value_idr, "IDR")}</span>
                <span>{formatCompactMoney(kpi.pipeline_value_usd, "USD")}</span>
              </PopoverTrigger>
              <DataPopover
                aria-label="Nilai Pipeline Aktif"
                className="w-auto max-w-[90vw] text-sm tabular-nums"
              >
                <p>{formatRupiah(kpi.pipeline_value_idr)}</p>
                <p>{formatUsd(kpi.pipeline_value_usd)}</p>
              </DataPopover>
            </Popover>
          </div>
        </div>
      </div>
    </SummaryPanel>
  );
});

function formatWinRate(rate: number) {
  return rate.toLocaleString("id-ID", {
    style: "percent",
    maximumFractionDigits: 1,
  });
}

type ChartOrTable = "chart" | "table";
const CHART_OR_TABLE: { value: ChartOrTable; label: string }[] = [
  { value: "chart", label: "Grafik" },
  { value: "table", label: "Tabel" },
];

function FunnelCard({ report, info }: { report: ReportSummary; info: string }) {
  const [view, setView] = useState<ChartOrTable>("chart");
  return (
    <Card className="min-w-0 @5xl/dashboard:h-[480px]">
      <ReportCardHeader
        title="Funnel"
        info={info}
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
            <FunnelChart report={report} />
          ) : (
            <FunnelTable report={report} />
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
 * Ringkasan per anggota untuk tabel tim. Heatmap memuat seluruh stage.
 * `showTotal` false di Dashboard Saya (isinya hanya satu TPS).
 */
function BreakdownTable({
  rows,
  total,
  heatMax,
  showTotal,
  compact,
}: {
  rows: ReportTenantBreakdownRow[];
  total: ReportBreakdownRow;
  heatMax?: number;
  showTotal: boolean;
  compact: boolean;
}) {
  const multiTenant = useMultiTenant();
  if (compact) {
    const values = (row: ReportBreakdownRow) => {
      const { poc, close_won: won, close_lost: lost } = row.stages;
      return (
        <>
          <TableCell>{row.projects_handled}</TableCell>
          <TableCell>{poc}</TableCell>
          <TableCell>{won}</TableCell>
          <TableCell>
            {won + lost > 0 ? formatWinRate(won / (won + lost)) : "–"}
          </TableCell>
        </>
      );
    };
    return (
      <Table className="tabular-nums">
        <TableHeader>
          <TableRow>
            <TableHead>Anggota</TableHead>
            <TableHead>Project</TableHead>
            <TableHead>POC</TableHead>
            <TableHead>{REPORT_LABELS.close_won}</TableHead>
            <TableHead>{REPORT_LABELS.win_rate}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((row) => (
            <TableRow key={`${row.tenant.id}:${row.personnel.id}`}>
              <TableCell className="min-w-36 whitespace-normal [overflow-wrap:anywhere]">
                {row.personnel.short_name}
                {multiTenant && ` (${row.tenant.name})`}
                {!row.personnel.active
                  ? " (nonaktif)"
                  : !row.personnel.active_member
                    ? " (bukan anggota aktif)"
                    : null}
              </TableCell>
              {values(row)}
            </TableRow>
          ))}
        </TableBody>
        {showTotal && (
          <TableFooter>
            <TableRow>
              <TableCell>Total Semua Anggota</TableCell>
              {values(total)}
            </TableRow>
          </TableFooter>
        )}
      </Table>
    );
  }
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
          caption="Semakin pekat warnanya, semakin banyak project pada stage tersebut."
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
            {REPORT_LABELS.projects_handled}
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
              Total Semua Anggota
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

const MEMBERS_PER_PAGE = 8;

function BreakdownCard({
  breakdown,
  scoped,
  info,
  personal,
}: {
  personal: boolean;
  breakdown: ReportSummary["breakdown"];
  scoped: boolean;
  info: string;
}) {
  const [view, setView] = useState<BreakdownView>(scoped ? "chart" : "table");
  const [selectedPage, setSelectedPage] = useState(1);
  const rows = [...breakdown.rows].sort(
    (a, b) =>
      b.projects_handled - a.projects_handled ||
      a.personnel.short_name.localeCompare(b.personnel.short_name, "id") ||
      a.tenant.name.localeCompare(b.tenant.name, "id"),
  );
  const noun =
    new Set(rows.map((row) => row.personnel.id)).size === rows.length
      ? "anggota"
      : "baris anggota";
  const pageCount = scoped
    ? 1
    : Math.max(1, Math.ceil(rows.length / MEMBERS_PER_PAGE));
  const page = Math.min(selectedPage, pageCount);
  const start = (page - 1) * MEMBERS_PER_PAGE;
  const visible = scoped ? rows : rows.slice(start, start + MEMBERS_PER_PAGE);
  // Pertahankan skala warna dan sumbu saat berpindah halaman.
  const heatMax =
    view === "heatmap"
      ? Math.max(
          0,
          ...rows.flatMap((row) =>
            BREAKDOWN_STAGE_KEYS.map((key) => row.stages[key]),
          ),
        )
      : undefined;
  const title =
    personal && breakdown.rows.length > 1
      ? "Rincian Project per Tim"
      : scoped
        ? "Rincian Project"
        : "Rincian per Anggota";
  const content =
    view === "chart" ? (
      <BreakdownChart rows={visible} max={rows[0]?.projects_handled} />
    ) : (
      <BreakdownTable
        rows={visible}
        total={breakdown.total}
        heatMax={heatMax}
        compact={!scoped && view === "table"}
        showTotal={!scoped}
      />
    );
  return (
    <Card className="min-w-0">
      <ReportCardHeader
        title={title}
        info={info}
        actions={
          <ViewToggle
            value={view}
            onChange={setView}
            options={BREAKDOWN_VIEWS}
            label={`Tampilan ${title}`}
          />
        }
      />
      <CardContent className="flex min-w-0 flex-col gap-4">
        {rows.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            Belum ada rincian project untuk periode ini.
          </p>
        ) : pageCount > 1 ? (
          <>
            <PagedResults
              page={page}
              size={MEMBERS_PER_PAGE}
              total={rows.length}
              noun={noun}
            >
              <div key={view} className="motion-fade">
                {content}
              </div>
            </PagedResults>
            <ListPagination
              page={page}
              pageCount={pageCount}
              total={rows.length}
              noun={noun}
              onPage={setSelectedPage}
            />
          </>
        ) : (
          <div key={view} className="motion-fade">
            {content}
          </div>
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
            : undefined
        }
        info={
          personal
            ? undefined
            : scoped
              ? "Aktivitas per minggu"
              : "Aktivitas tim per minggu"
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
          <Dialog>
            <DialogTrigger className="min-h-11 self-start rounded-md text-left text-sm font-semibold text-link control-focus hover:underline">
              Lihat rincian {productivity.series.length} anggota
            </DialogTrigger>
            <DialogContent
              aria-describedby={undefined}
              className="sm:max-w-4xl"
            >
              <DialogTitle className="pr-8">
                Produktivitas per Anggota
              </DialogTitle>
              <ProductivityHeatmap productivity={productivity} />
            </DialogContent>
          </Dialog>
        ) : (
          <ProductivityHeatmap productivity={productivity} />
        )}
      </CardContent>
    </Card>
  );
}

function WeekLink({
  week,
  person,
  count,
}: {
  week: ReportSummary["productivity"]["weeks"][number] | undefined;
  person: ReportSummary["productivity"]["series"][number];
  count: number;
}) {
  if (!week) return count;
  return (
    <Link
      className="control-focus flex min-h-11 min-w-11 items-center justify-center rounded-md px-2 hover:bg-control-hover hover:text-link hover:underline"
      to="/activities"
      search={{ from: week.start, to: week.end, tps: person.personnel_id }}
      aria-label={`${count} aktivitas ${person.short_name}, ${weekLabel(week)}`}
    >
      {count}
    </Link>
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
                  <dd className="tabular-nums">
                    <WeekLink
                      week={productivity.weeks[index]}
                      person={series}
                      count={count}
                    />
                  </dd>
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
                      className="rounded-sm text-center tabular-nums"
                      style={heatStyle(count, max)}
                    >
                      <WeekLink
                        week={productivity.weeks[index]}
                        person={series}
                        count={count}
                      />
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
      <CardContent>
        <section
          key={view}
          aria-label="Pelatihan dan Sertifikasi"
          // biome-ignore lint/a11y/noNoninteractiveTabindex: Keyboard users need to scroll this viewport.
          tabIndex={0}
          className="motion-fade h-[min(18.75rem,65dvh)] overflow-auto rounded-md control-focus [scrollbar-gutter:stable]"
        >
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
        </section>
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
  division,
  onMonthChange,
  queue,
  onQueueChange,
  embedded = false,
}: {
  title: string;
  description?: string;
  month: string;
  tps?: string;
  division?: "ps" | "tps";
  onMonthChange: (month: string) => void;
  queue?: "stale" | "poc" | "certs";
  onQueueChange?: (queue: "stale" | "poc" | "certs" | undefined) => void;
  /** Di dalam halaman Dashboard (tab Laporan lengkap): judul dan bulan dari halaman induk. */
  embedded?: boolean;
}) {
  // Dashboard Saya (tps terisi) vs Management View.
  const scoped = tps !== undefined;
  const personal = scoped && !embedded;
  const { me, access, selected, teamIds } = useReportTeams(
    embedded ? (division ?? "all") : undefined,
  );
  const query = useQuery(reportQueryOptions(month, tps, teamIds));
  const report = query.data;
  const effectiveTeams = teamIds ?? selected;
  const multiTenant = effectiveTeams.length > 1;
  const teamLabel = teamScopeLabel(teamScope(access, effectiveTeams));
  const comparison =
    multiTenant && report?.by_tenant && report.by_tenant.length > 1
      ? report.by_tenant
      : null;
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
    <ReportScope.Provider
      value={{ tps, team: embedded ? division : undefined }}
    >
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
          <QueryError
            error={query.error}
            onRetry={() => void query.refetch()}
          />
        ) : null}
        {embedded && !me.data && me.isError ? (
          <QueryError error={me.error} onRetry={() => void me.refetch()} />
        ) : me.data && teamIds?.length === 0 ? (
          <EmptyState
            title="Belum ada tim yang dipilih untuk divisi ini."
            description="Pilih tim lain untuk melihat laporan."
          />
        ) : query.isPending ? (
          <div
            role="status"
            className="flex flex-col gap-4 @min-[900px]/dashboard:gap-6"
          >
            <span className="sr-only">Memuat laporan…</span>
            <SummarySkeleton />
            {personal ? (
              <div className="grid gap-4 @min-[840px]/dashboard:grid-cols-2 @min-[900px]/dashboard:gap-6">
                <Skeleton className="h-80 rounded-xl" />
                <Skeleton className="h-80 rounded-xl" />
              </div>
            ) : (
              <>
                <Skeleton className="h-52 rounded-xl @min-[900px]/dashboard:h-32" />
                {multiTenant && <Skeleton className="h-80 rounded-xl" />}
              </>
            )}
          </div>
        ) : null}

        {report ? (
          <div
            className={
              personal
                ? "dashboard-groups page-stack"
                : "dashboard-groups flex flex-col gap-4 @min-[900px]/dashboard:gap-6"
            }
          >
            {isEmpty && query.isPlaceholderData && (
              <p role="status" className="text-sm text-muted-foreground">
                {reportLoadingText(report.month, month)}
              </p>
            )}
            {isEmpty ? (
              <EmptyState
                title="Belum ada data untuk periode ini."
                description="Pilih periode lain untuk melihat laporan."
              />
            ) : null}

            {isEmpty ? (
              <>
                {Object.values(report.attention).some(
                  (items) => items.length > 0,
                ) && (
                  <AttentionCard
                    division={division}
                    compact={!personal}
                    attention={report.attention}
                    tps={tps}
                    queue={queue}
                    onQueueChange={onQueueChange}
                  />
                )}
                {personal &&
                  report.trend?.some(({ kpi }) => kpi.projects_handled > 0) && (
                    <PersonalTrend
                      trend={report.trend}
                      month={report.month}
                      onMonthChange={onMonthChange}
                    />
                  )}
              </>
            ) : personal ? (
              <PersonalReport
                onMonthChange={onMonthChange}
                loadingMonth={query.isPlaceholderData ? month : undefined}
                report={report}
                tps={tps}
                queue={queue}
                onQueueChange={(value) => onQueueChange?.(value)}
                attention={
                  <AttentionCard
                    division={division}
                    attention={report.attention}
                    tps={tps}
                    queue={queue}
                    onQueueChange={onQueueChange}
                  />
                }
                funnel={
                  <>
                    <dl className="flex flex-wrap gap-x-6 gap-y-2 text-sm">
                      {(["close_lost", "bundle"] as const).map((metric) => (
                        <div
                          key={metric}
                          className={cn(
                            metricTarget,
                            "flex items-center gap-2 py-1.5",
                          )}
                        >
                          <dt>
                            <MetricLabel metric={metric} report={report} />
                          </dt>
                          <dd className="font-semibold">
                            {report.kpi[metric]}
                          </dd>
                        </div>
                      ))}
                    </dl>
                    <FunnelCard
                      report={report}
                      info="Jumlah project yang mencapai setiap stage"
                    />
                  </>
                }
                breakdown={
                  <BreakdownCard
                    personal
                    scoped
                    breakdown={report.breakdown}
                    info="Project yang saya tangani"
                  />
                }
                comparison={
                  comparison ? <TeamComparison rows={comparison} /> : null
                }
                productivity={
                  <ProductivityHeatmap productivity={report.productivity} />
                }
                certificates={
                  <CertRecapCard recap={report.cert_recap} scoped />
                }
              />
            ) : (
              <>
                <ReportSummaryPanel
                  report={report}
                  loadingMonth={query.isPlaceholderData ? month : undefined}
                />
                <div id="tindakan" className="min-w-0 scroll-mt-24">
                  <AttentionCard
                    division={division}
                    compact
                    attention={report.attention}
                    tps={tps}
                    queue={queue}
                    onQueueChange={onQueueChange}
                  />
                </div>
                <TeamReportDetails
                  report={report}
                  comparison={comparison}
                  scoped={scoped}
                />
              </>
            )}
          </div>
        ) : null}
      </div>
    </ReportScope.Provider>
  );
}

// Membuka antrean hanya mengubah URL dan dialog, bukan data tabel dan grafik.
const TeamReportDetails = memo(function TeamReportDetails({
  report,
  comparison,
  scoped,
}: {
  report: ReportSummary;
  comparison: ReportSummary["by_tenant"] | null;
  scoped: boolean;
}) {
  return (
    <>
      {comparison && (
        <div id="tim" className="min-w-0 scroll-mt-24">
          <TeamComparison rows={comparison} />
        </div>
      )}
      <div id="rincian" className="min-w-0 scroll-mt-24">
        <BreakdownCard
          personal={false}
          breakdown={report.breakdown}
          scoped={scoped}
          info={
            scoped
              ? "Project yang saya tangani"
              : "Jumlah project yang ditangani setiap anggota"
          }
        />
      </div>
      <div className="grid gap-4 @min-[900px]/dashboard:grid-cols-2 @min-[900px]/dashboard:gap-6">
        <div id="produktivitas" className="min-w-0 scroll-mt-24">
          <ProductivityCard
            personal={false}
            month={report.month}
            productivity={report.productivity}
            scoped={scoped}
          />
        </div>
        <div id="sertifikasi" className="min-w-0 scroll-mt-24">
          <CertRecapCard recap={report.cert_recap} scoped={scoped} />
        </div>
      </div>
    </>
  );
});
