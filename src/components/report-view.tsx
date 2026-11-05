import { todayJakarta } from "@shared/dates";
import { formatRupiah, formatTanggal } from "@shared/format";
import type {
  ReportAttentionProject,
  ReportBreakdownRow,
  ReportCertRow,
  ReportKpi,
  ReportSummary,
} from "@shared/types";
import { useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { PageHeader } from "@/components/page-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { errorMessage } from "@/lib/api-error";
import { reportQueryOptions } from "@/lib/reports";
import { cn } from "@/lib/utils";
import { weekLabel } from "@/lib/week-label";

const ALL = "ALL";
const MONTH_OPTIONS_COUNT = 24;

/** Pilihan bulan: ALL lalu 24 bulan terakhir (Asia/Jakarta). */
function monthOptions(): string[] {
  const today = todayJakarta();
  const [year = 0, month = 1] = today.split("-").map(Number);
  const options = [ALL];
  for (let back = 0; back < MONTH_OPTIONS_COUNT; back++) {
    const date = new Date(Date.UTC(year, month - 1 - back, 1));
    options.push(
      `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`,
    );
  }
  return options;
}

function monthLabel(month: string): string {
  if (month === ALL) return "Semua bulan";
  const [year = 0, monthNumber = 1] = month.split("-").map(Number);
  const date = new Date(Date.UTC(year, monthNumber - 1, 1));
  return date.toLocaleDateString("id-ID", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
}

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
    <Card>
      <CardContent className="flex flex-col gap-1 p-4">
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
            {formatRupiah(kpi.pipeline_value_idr)}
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

function FunnelBars({ funnel }: { funnel: ReportSummary["funnel"] }) {
  const max = Math.max(1, ...funnel.map((item) => item.count));
  return (
    <ul className="flex flex-col gap-2">
      {funnel.map((item) => (
        <li
          key={item.stage}
          className="grid grid-cols-[8rem_1fr_3rem] items-center gap-2 text-sm"
        >
          <span className="truncate">{item.label}</span>
          <div className="h-3 rounded bg-muted">
            <div
              className="h-3 rounded bg-primary"
              style={{ width: `${(item.count / max) * 100}%` }}
            />
          </div>
          <span className="text-right tabular-nums">{item.count}</span>
        </li>
      ))}
    </ul>
  );
}

const BREAKDOWN_GROUPS = [
  { label: "Above Funnel", keys: ["presentation", "demo_solution"] },
  { label: "In Funnel", keys: ["sizing", "assessment", "poc"] },
  { label: "Commit", keys: ["tech_proposal"] },
  { label: "Final", keys: ["close_won", "close_lost"] },
] as const;

const STAGE_HEADERS: Record<string, string> = {
  presentation: "Presentation",
  demo_solution: "Demo Solution",
  sizing: "Sizing",
  assessment: "Assessment",
  poc: "POC",
  tech_proposal: "Tech Proposal",
  close_won: "Close Won",
  close_lost: "Close Lost",
};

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

function ProductivityBars({
  productivity,
}: {
  productivity: ReportSummary["productivity"];
}) {
  const max = Math.max(
    1,
    ...productivity.series.flatMap((series) => series.counts),
  );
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
                  className="text-right"
                >
                  <div className="ml-auto flex w-20 items-center gap-1">
                    <div className="h-2 flex-1 rounded bg-muted">
                      <div
                        className="h-2 rounded bg-primary"
                        style={{ width: `${(count / max) * 100}%` }}
                      />
                    </div>
                    <span className="tabular-nums">{count}</span>
                  </div>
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

function AttentionList({
  title,
  items,
  unit,
}: {
  title: string;
  items: ReportAttentionProject[];
  unit: string;
}) {
  return (
    <div className="flex flex-col gap-2">
      <h3 className="font-medium text-sm">
        {title} ({items.length})
      </h3>
      {items.length === 0 ? (
        <p className="text-muted-foreground text-sm">Tidak ada.</p>
      ) : (
        <ul className="flex flex-col gap-1 text-sm">
          {items.map((item) => (
            <li key={item.id} className="flex justify-between gap-2">
              <span className="truncate">
                {item.customer_name} · {item.owner_short_name}
              </span>
              <span className="whitespace-nowrap tabular-nums text-muted-foreground">
                {item.days} {unit}
              </span>
            </li>
          ))}
        </ul>
      )}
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
      <PageHeader
        title={title}
        description={description}
        actions={
          <Select value={month} onValueChange={onMonthChange}>
            <SelectTrigger aria-label="Bulan laporan" className="w-48">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {monthOptions().map((option) => (
                <SelectItem key={option} value={option}>
                  {monthLabel(option)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        }
      />

      {query.isError ? (
        <p className="text-destructive text-sm">{errorMessage(query.error)}</p>
      ) : null}
      {query.isPending ? (
        <p className="text-muted-foreground text-sm">Memuat laporan.</p>
      ) : null}

      {report ? (
        <>
          {isEmpty ? (
            <Card>
              <CardContent className="p-4 text-sm text-muted-foreground">
                Belum ada data di periode ini. Mulai dengan mencatat project di
                Funnel dan aktivitas di halaman Aktivitas. Angka di sini akan
                terisi otomatis.
              </CardContent>
            </Card>
          ) : null}

          <KpiGrid kpi={report.kpi} delta={report.kpi_delta} />

          <div className="grid gap-4 lg:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Funnel</CardTitle>
              </CardHeader>
              <CardContent>
                <FunnelBars funnel={report.funnel} />
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Perlu perhatian</CardTitle>
              </CardHeader>
              <CardContent className="flex flex-col gap-4">
                <AttentionList
                  title="Perlu diupdate"
                  items={report.attention.stale}
                  unit="hari"
                />
                <AttentionList
                  title="POC terlalu lama"
                  items={report.attention.poc_too_long}
                  unit="hari"
                />
                <div className="flex flex-col gap-2">
                  <h3 className="font-medium text-sm">
                    Sertifikasi expired dalam 90 hari (
                    {report.attention.expiring_certs.length})
                  </h3>
                  {report.attention.expiring_certs.length === 0 ? (
                    <p className="text-muted-foreground text-sm">Tidak ada.</p>
                  ) : (
                    <ul className="flex flex-col gap-1 text-sm">
                      {report.attention.expiring_certs.map((item) => (
                        <li
                          key={item.id}
                          className="flex justify-between gap-2"
                        >
                          <span className="truncate">
                            {item.name} · {item.personnel_short_name}
                          </span>
                          <span className="tabular-nums text-muted-foreground">
                            {formatTanggal(item.expiry)}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </CardContent>
            </Card>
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
            <CardContent>
              <ProductivityBars productivity={report.productivity} />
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
