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
import { ReportCardHeader } from "./report-card-header";

function winRateText(winRate: number | null): string {
  return winRate === null ? "–" : `${(winRate * 100).toFixed(0)}%`;
}

/**
 * KPI per Tenant di bawah kartu KPI gabungan. Hanya dirender saat
 * Pilihan_Tenant lebih dari satu (`by_tenant` tidak null). Urutan Tenant
 * mengikuti server (urut nama).
 */
export function TenantKpiTable({
  rows,
}: {
  rows: NonNullable<ReportSummary["by_tenant"]>;
}) {
  return (
    <Card className="min-w-0">
      <ReportCardHeader
        title="KPI per tim"
        subtitle="Rincian kartu KPI di atas untuk tiap tim terpilih"
      />
      <CardContent>
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Tim</TableHead>
                <TableHead className="text-right">Projects Handled</TableHead>
                <TableHead className="text-right">Close Won</TableHead>
                <TableHead className="text-right">Close Lost</TableHead>
                <TableHead className="text-right">POC</TableHead>
                <TableHead className="text-right">Bundle</TableHead>
                <TableHead className="text-right">Pipeline</TableHead>
                <TableHead className="text-right">Win Rate</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map(({ tenant, kpi }) => (
                <TableRow key={tenant.id}>
                  <TableCell className="whitespace-nowrap">
                    {tenant.name}
                  </TableCell>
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
                    {kpi.pipeline_count} ({formatRupiah(kpi.pipeline_value_idr)}{" "}
                    · {formatUsd(kpi.pipeline_value_usd)})
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {winRateText(kpi.win_rate)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </CardContent>
    </Card>
  );
}
