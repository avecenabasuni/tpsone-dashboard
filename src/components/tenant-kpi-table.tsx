import { formatRupiah, formatUsd } from "@shared/format";
import type { ReportSummary } from "@shared/types";
import { Card, CardContent } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { REPORT_LABELS } from "@/lib/dashboard-labels";
import { ReportCardHeader } from "./report-card-header";

function winRateText(winRate: number | null): string {
  return winRate === null ? "â€“" : `${(winRate * 100).toFixed(0)}%`;
}

/**
 * KPI per Tenant. Hanya dirender saat Pilihan_Tenant lebih dari satu
 * (`by_tenant` tidak null). Urutan Tenant mengikuti server (urut nama).
 * `bare`: tabel saja, untuk tampilan Tabel di kartu Perbandingan tim.
 */
export function TenantKpiTable({
  rows,
  bare = false,
}: {
  rows: NonNullable<ReportSummary["by_tenant"]>;
  bare?: boolean;
}) {
  const table = (
    <Table
      className={bare ? "[&_th]:h-14 [&_td]:h-14 [&_td]:py-1.5" : undefined}
    >
      <TableHeader>
        <TableRow>
          <TableHead>Tim</TableHead>
          <TableHead className="text-right">
            {REPORT_LABELS.projects_handled}
          </TableHead>
          <TableHead className="text-right">
            {REPORT_LABELS.close_won}
          </TableHead>
          <TableHead className="text-right">
            {REPORT_LABELS.close_lost}
          </TableHead>
          <TableHead className="text-right">{REPORT_LABELS.poc}</TableHead>
          <TableHead className="text-right">{REPORT_LABELS.bundle}</TableHead>
          <TableHead className="text-right">
            {REPORT_LABELS.pipeline_count}
          </TableHead>
          <TableHead className="text-right">
            {REPORT_LABELS.win_rate}
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map(({ tenant, kpi }) => (
          <TableRow key={tenant.id}>
            <TableCell className="whitespace-nowrap">{tenant.name}</TableCell>
            <TableCell className="text-right tabular-nums">
              {kpi.projects_handled}
            </TableCell>
            <TableCell className="text-right tabular-nums">
              {kpi.close_won}
            </TableCell>
            <TableCell className="text-right tabular-nums">
              {kpi.close_lost}
            </TableCell>
            <TableCell className="text-right tabular-nums">
              {kpi.poc}
            </TableCell>
            <TableCell className="text-right tabular-nums">
              {kpi.bundle}
            </TableCell>
            <TableCell className="text-right tabular-nums whitespace-nowrap">
              {kpi.pipeline_count} deal
              <span className="block text-muted-foreground text-xs">
                {formatRupiah(kpi.pipeline_value_idr)} dan{" "}
                {formatUsd(kpi.pipeline_value_usd)}
              </span>
            </TableCell>
            <TableCell className="text-right tabular-nums">
              {winRateText(kpi.win_rate)}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
  if (bare) return table;
  return (
    <Card className="min-w-0">
      <ReportCardHeader
        title="KPI per Tim"
        info="Rincian KPI untuk setiap tim yang dipilih"
      />
      <CardContent>{table}</CardContent>
    </Card>
  );
}
