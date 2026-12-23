import { formatRupiah, formatUsd } from "@shared/format";
import type {
  ReportBreakdownRow,
  ReportCertCounts,
  ReportCertRow,
  ReportKpi,
  ReportSummary,
  ReportTenantBreakdownRow,
} from "@shared/types";
import { useQuery } from "@tanstack/react-query";
import {
  type CSSProperties,
  type ReactNode,
  useState,
  useSyncExternalStore,
} from "react";
import { ActivityTrendChart } from "@/components/activity-trend-chart";
import { AnimatedNumber } from "@/components/animated-number";
import { AttentionCard } from "@/components/attention-card";
import { BreakdownChart } from "@/components/breakdown-chart";
import { CertRecapChart } from "@/components/cert-recap-chart";
import { EmptyState } from "@/components/empty-state";
import { FunnelChart, FunnelTable } from "@/components/funnel-chart";
import { MonthPicker } from "@/components/month-picker";
import { PageHeader } from "@/components/page-header";
import { QueryError } from "@/components/query-error";
import { ReportCardHeader, ViewToggle } from "@/components/report-card-header";
import { TeamComparison } from "@/components/team-comparison";
import { Card, CardContent } from "@/components/ui/card";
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
import { BREAKDOWN_GROUPS, STAGE_HEADERS } from "@/lib/report-stages";
import { reportQueryOptions } from "@/lib/reports";
import { teamScope, teamScopeLabel } from "@/lib/team-scope";
import { getSelected, subscribeSelection } from "@/lib/tenant-selection";
import { cn } from "@/lib/utils";
import { weekLabel } from "@/lib/week-label";

/** Selisih berwarna. Bilangan positif hijau, negatif merah, nol netral. */
function Delta({
  value,
  percent = false,
}: {
  value: number | null;
  percent?: boolean;
}) {
  if (value === null) return null;
  const text = percent
    ? `${value > 0 ? "+" : ""}${(value * 100).toFixed(1)} poin`
    : `${value > 0 ? "+" : ""}${value.toLocaleString("id-ID")}`;
  return (
    <span
      className={cn(
        "text-xs tabular-nums",
        value > 0 && "text-positive",
        value < 0 && "text-negative",
        value === 0 && "text-muted-foreground",
      )}
    >
      {text} vs bulan lalu
    </span>
  );
}

function KpiCard({
  label,
  value,
  unit,
  delta,
  deltaPercent,
  extra,
  index,
}: {
  label: string;
  value: ReactNode;
  unit?: string;
  delta: number | null;
  deltaPercent?: boolean;
  extra?: ReactNode;
  /** Urutan kartu, untuk jeda animasi masuk yang bertahap. */
  index: number;
}) {
  return (
    <div
      className="motion-enter motion-lift flex min-w-0 flex-col justify-between gap-4 rounded-xl bg-card p-5 md:p-6"
      style={{ "--enter-delay": `${80 + index * 40}ms` } as CSSProperties}
    >
      <span className="text-[13px] text-muted-foreground leading-tight">
        {label}
      </span>
      <div className="flex min-w-0 flex-col gap-1.5">
        <div className="flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-1">
          <span className="flex items-baseline gap-1">
            <span className="font-light text-[40px] tabular-nums leading-none tracking-tight">
              {value}
            </span>
            {unit ? (
              <span className="text-muted-foreground text-sm">{unit}</span>
            ) : null}
          </span>
          {extra}
        </div>
        <Delta value={delta} percent={deltaPercent} />
      </div>
    </div>
  );
}

function KpiGrid({ kpi, delta }: { kpi: ReportKpi; delta: ReportKpi | null }) {
  const winRate =
    kpi.win_rate === null ? (
      "–"
    ) : (
      <AnimatedNumber value={Math.round(kpi.win_rate * 100)} />
    );
  return (
    <div className="grid grid-cols-2 gap-4 md:grid-cols-4 xl:grid-cols-[repeat(5,minmax(0,1fr))_minmax(0,1.7fr)_minmax(0,1fr)]">
      <KpiCard
        index={0}
        label="Projects Handled"
        value={<AnimatedNumber value={kpi.projects_handled} />}
        unit="project"
        delta={delta?.projects_handled ?? null}
      />
      <KpiCard
        index={1}
        label="Close Won"
        value={<AnimatedNumber value={kpi.close_won} />}
        delta={delta?.close_won ?? null}
      />
      <KpiCard
        index={2}
        label="Close Lost"
        value={<AnimatedNumber value={kpi.close_lost} />}
        delta={delta?.close_lost ?? null}
      />
      <KpiCard
        index={3}
        label="POC"
        value={<AnimatedNumber value={kpi.poc} />}
        delta={delta?.poc ?? null}
      />
      <KpiCard
        index={4}
        label="Bundle"
        value={<AnimatedNumber value={kpi.bundle} />}
        delta={delta?.bundle ?? null}
      />
      <KpiCard
        index={5}
        label="Pipeline"
        value={<AnimatedNumber value={kpi.pipeline_count} />}
        delta={delta?.pipeline_count ?? null}
        extra={
          <span className="flex min-w-0 flex-col text-muted-foreground text-xs tabular-nums leading-snug">
            <span>{formatRupiah(kpi.pipeline_value_idr)}</span>
            <span>{formatUsd(kpi.pipeline_value_usd)}</span>
          </span>
        }
      />
      <KpiCard
        index={6}
        label="Win Rate"
        value={winRate}
        unit={kpi.win_rate === null ? undefined : "%"}
        delta={delta?.win_rate ?? null}
        deltaPercent
      />
    </div>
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
    <Card className="motion-enter min-w-0 lg:h-[460px] [--enter-delay:40ms]">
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
              TOTAL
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
  { value: "heatmap", label: "Heatmap stage" },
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
        title="Breakdown per orang"
        subtitle={subtitle}
        actions={
          <ViewToggle
            value={view}
            onChange={setView}
            options={BREAKDOWN_VIEWS}
            label="Tampilan Breakdown per orang"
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
          scoped
            ? "Aktivitas saya per minggu"
            : "Aktivitas per minggu, total tim (atas) dan per orang (bawah)"
        }
      />
      <CardContent className="flex flex-col gap-4">
        <ActivityTrendChart
          key={String(revealed)}
          productivity={productivity}
        />
        <ProductivityHeatmap productivity={productivity} />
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
        title="Rekap training dan sertifikasi"
        actions={
          <ViewToggle
            value={view}
            onChange={setView}
            options={CHART_OR_TABLE}
            label="Tampilan Rekap training dan sertifikasi"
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
                TOTAL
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
  // Lingkup tim di eyebrow, hanya bila actor bisa memilih lebih dari satu tim.
  const eyebrow =
    access.length > 1
      ? `Laporan · ${teamScopeLabel(teamScope(access, selected))}`
      : "Laporan";

  const isEmpty =
    report !== undefined &&
    report.kpi.projects_handled === 0 &&
    report.cert_recap.total.training + report.cert_recap.total.certification ===
      0 &&
    report.productivity.series.every((series) =>
      series.counts.every((count) => count === 0),
    );

  return (
    <div className="flex flex-col gap-8">
      {embedded ? null : (
        <div className="flex flex-wrap items-end justify-between gap-4">
          <PageHeader
            eyebrow={eyebrow}
            title={title}
            description={description}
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
        <div className="flex flex-col gap-8">
          <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
            <Skeleton className="h-36 rounded-xl" />
            <Skeleton className="h-36 rounded-xl" />
            <Skeleton className="h-36 rounded-xl" />
            <Skeleton className="h-36 rounded-xl" />
          </div>
          <Skeleton className="h-80 rounded-xl" />
          <Skeleton className="h-64 rounded-xl" />
        </div>
      ) : null}

      {report ? (
        <div
          className="motion-dim flex flex-col gap-8"
          aria-busy={query.isPlaceholderData}
        >
          {isEmpty ? (
            <EmptyState
              title="Belum ada data di periode ini."
              description="Mulai dengan mencatat project di Funnel dan aktivitas di halaman Aktivitas. Angka di sini akan terisi otomatis."
            />
          ) : null}

          <KpiGrid kpi={report.kpi} delta={report.kpi_delta} />

          {multiTenant && report.by_tenant ? (
            <TeamComparison rows={report.by_tenant} />
          ) : null}

          <div className="grid gap-6 lg:grid-cols-2">
            <FunnelCard
              funnel={report.funnel}
              handled={report.kpi.projects_handled}
              subtitle={scoped ? "Project saya per stage" : "Project per stage"}
            />
            <AttentionCard attention={report.attention} tps={tps} />
          </div>

          <BreakdownCard
            breakdown={report.breakdown}
            scoped={scoped}
            subtitle={
              scoped
                ? "Project yang saya tangani"
                : "Project yang ditangani tiap orang"
            }
          />

          <ProductivityCard
            productivity={report.productivity}
            scoped={scoped}
          />

          <CertRecapCard recap={report.cert_recap} scoped={scoped} />
        </div>
      ) : null}
    </div>
  );
}
