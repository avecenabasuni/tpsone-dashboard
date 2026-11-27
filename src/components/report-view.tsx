import { formatUsd } from "@shared/format";
import type {
  ReportBreakdownRow,
  ReportCertRow,
  ReportKpi,
  ReportSummary,
} from "@shared/types";
import { useQuery } from "@tanstack/react-query";
import { type ReactNode, useState } from "react";
import { ActivityTrendChart } from "@/components/activity-trend-chart";
import { AttentionCard } from "@/components/attention-card";
import { EmptyState } from "@/components/empty-state";
import { FunnelChart, FunnelTable } from "@/components/funnel-chart";
import { MonthPicker } from "@/components/month-picker";
import { PageHeader } from "@/components/page-header";
import { QueryError } from "@/components/query-error";
import { ReportCardHeader, ViewToggle } from "@/components/report-card-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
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
import { BREAKDOWN_GROUPS, STAGE_HEADERS } from "@/lib/report-stages";
import { reportQueryOptions } from "@/lib/reports";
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
        value > 0 && "text-emerald-600",
        value < 0 && "text-destructive",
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
  delta,
  deltaPercent,
  extra,
}: {
  label: string;
  value: ReactNode;
  delta: number | null;
  deltaPercent?: boolean;
  extra?: ReactNode;
}) {
  return (
    <Card className="min-w-0">
      <CardContent className="flex min-w-0 flex-col gap-1 p-4">
        <span className="text-muted-foreground text-xs">{label}</span>
        <span className="font-semibold text-2xl tabular-nums">{value}</span>
        {extra}
        <Delta value={delta} percent={deltaPercent} />
      </CardContent>
    </Card>
  );
}

function KpiGrid({ kpi, delta }: { kpi: ReportKpi; delta: ReportKpi | null }) {
  const winRate =
    kpi.win_rate === null ? "–" : `${(kpi.win_rate * 100).toFixed(0)}%`;
  return (
    <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
      <KpiCard
        label="Projects Handled"
        value={kpi.projects_handled}
        delta={delta?.projects_handled ?? null}
      />
      <KpiCard
        label="Close Won"
        value={kpi.close_won}
        delta={delta?.close_won ?? null}
      />
      <KpiCard
        label="Close Lost"
        value={kpi.close_lost}
        delta={delta?.close_lost ?? null}
      />
      <KpiCard label="POC" value={kpi.poc} delta={delta?.poc ?? null} />
      <KpiCard
        label="Bundle"
        value={kpi.bundle}
        delta={delta?.bundle ?? null}
      />
      <KpiCard
        label="Pipeline"
        value={kpi.pipeline_count}
        delta={delta?.pipeline_count ?? null}
        extra={
          <span className="text-muted-foreground text-xs">
            {formatUsd(kpi.pipeline_value_usd)}
          </span>
        }
      />
      <KpiCard
        label="Win Rate"
        value={winRate}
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
    <Card className="min-w-0 lg:h-[460px]">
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
        {view === "chart" ? (
          <FunnelChart funnel={funnel} handled={handled} />
        ) : (
          <FunnelTable funnel={funnel} />
        )}
      </CardContent>
    </Card>
  );
}

function BreakdownCells({ row }: { row: ReportBreakdownRow }) {
  return (
    <>
      <TableCell className="text-right tabular-nums">
        {row.projects_handled}
      </TableCell>
      {BREAKDOWN_GROUPS.flatMap((group) => group.keys).map((key) => (
        <TableCell key={key} className="text-right tabular-nums">
          {row.stages[key]}
        </TableCell>
      ))}
    </>
  );
}

function BreakdownTable({
  rows,
  total,
}: {
  rows: ReportBreakdownRow[];
  total: ReportBreakdownRow;
}) {
  return (
    <div className="overflow-x-auto">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead rowSpan={2}>TPS</TableHead>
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
            {BREAKDOWN_GROUPS.flatMap((group) => group.keys).map((key) => (
              <TableHead key={key} className="text-right whitespace-nowrap">
                {STAGE_HEADERS[key]}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((row) => (
            <TableRow key={row.personnel.id}>
              <TableCell className="whitespace-nowrap">
                {row.personnel.short_name}
                {!row.personnel.active ? (
                  <span className="ml-1 text-muted-foreground text-xs">
                    (nonaktif)
                  </span>
                ) : null}
              </TableCell>
              <BreakdownCells row={row} />
            </TableRow>
          ))}
        </TableBody>
        <TableFooter>
          <TableRow>
            <TableCell className="font-medium">TOTAL</TableCell>
            <BreakdownCells row={total} />
          </TableRow>
        </TableFooter>
      </Table>
    </div>
  );
}

/** Angka aktivitas per TPS per minggu, pelengkap grafik produktivitas. */
function ProductivityTable({
  productivity,
}: {
  productivity: ReportSummary["productivity"];
}) {
  return (
    <div className="overflow-x-auto">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>TPS</TableHead>
            {productivity.weeks.map((week) => (
              <TableHead
                key={week.start}
                className="text-right whitespace-nowrap"
              >
                {weekLabel(week)}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {productivity.series.map((series) => (
            <TableRow key={series.personnel_id}>
              <TableCell>{series.short_name}</TableCell>
              {series.counts.map((count, index) => (
                <TableCell
                  key={productivity.weeks[index]?.start ?? index}
                  className="text-right tabular-nums"
                >
                  {count}
                </TableCell>
              ))}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

function CertTable({
  rows,
  total,
}: {
  rows: ReportCertRow[];
  total: ReportCertRow;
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
  return (
    <div className="overflow-x-auto">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>TPS</TableHead>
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
              <TableCell>{row.personnel.short_name}</TableCell>
              {keys.map((key) => (
                <TableCell key={key} className="text-right tabular-nums">
                  {row[key]}
                </TableCell>
              ))}
            </TableRow>
          ))}
        </TableBody>
        <TableFooter>
          <TableRow>
            <TableCell className="font-medium">TOTAL</TableCell>
            {keys.map((key) => (
              <TableCell key={key} className="text-right tabular-nums">
                {total[key]}
              </TableCell>
            ))}
          </TableRow>
        </TableFooter>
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
}: {
  title: string;
  description: string;
  month: string;
  tps?: string;
  onMonthChange: (month: string) => void;
}) {
  const query = useQuery(reportQueryOptions(month, tps));
  const report = query.data;

  const isEmpty =
    report !== undefined &&
    report.kpi.projects_handled === 0 &&
    report.cert_recap.total.training + report.cert_recap.total.certification ===
      0 &&
    report.productivity.series.every((series) =>
      series.counts.every((count) => count === 0),
    );

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <PageHeader title={title} description={description} />
        <MonthPicker
          value={month}
          onChange={onMonthChange}
          className="w-full sm:w-auto"
        />
      </div>

      {query.isError ? (
        <QueryError error={query.error} onRetry={() => void query.refetch()} />
      ) : null}
      {query.isPending ? (
        <div className="flex flex-col gap-6">
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <Skeleton className="h-24" />
            <Skeleton className="h-24" />
            <Skeleton className="h-24" />
            <Skeleton className="h-24" />
          </div>
          <Skeleton className="h-80" />
          <Skeleton className="h-64" />
        </div>
      ) : null}

      {report ? (
        <>
          {isEmpty ? (
            <EmptyState
              title="Belum ada data di periode ini."
              description="Mulai dengan mencatat project di Funnel dan aktivitas di halaman Aktivitas. Angka di sini akan terisi otomatis."
            />
          ) : null}

          <KpiGrid kpi={report.kpi} delta={report.kpi_delta} />

          <div className="grid gap-4 lg:grid-cols-2">
            <FunnelCard
              funnel={report.funnel}
              handled={report.kpi.projects_handled}
              subtitle="Project per stage"
            />
            <AttentionCard attention={report.attention} tps={tps} />
          </div>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Breakdown per TPS</CardTitle>
            </CardHeader>
            <CardContent>
              <BreakdownTable
                rows={report.breakdown.rows}
                total={report.breakdown.total}
              />
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">
                Produktivitas (aktivitas per minggu)
              </CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-4">
              <ActivityTrendChart productivity={report.productivity} />
              <ProductivityTable productivity={report.productivity} />
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">
                Rekap training dan sertifikasi
              </CardTitle>
            </CardHeader>
            <CardContent>
              <CertTable
                rows={report.cert_recap.rows}
                total={report.cert_recap.total}
              />
            </CardContent>
          </Card>
        </>
      ) : null}
    </div>
  );
}
