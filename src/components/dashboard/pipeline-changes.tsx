import { todayJakarta } from "@shared/dates";
import { formatNumber } from "@shared/format";
import type { CommercialReport } from "@shared/types";
import { InfoHint } from "@/components/info-hint";
import { Card } from "@/components/ui/card";
import { Disclosure } from "@/components/ui/disclosure";
import {
  isFutureQuarter,
  parseQuarter,
  quarterKey,
  quarterLabel,
  shiftQuarter,
} from "@/lib/dashboard-views";

const categories = [
  ["created", "Project Baru"],
  ["increased", "Nilai Naik"],
  ["decreased", "Nilai Turun"],
  ["shifted", "Target Close Bergeser"],
] as const;

export function PipelineChanges({
  report,
  expanded = false,
}: {
  report: CommercialReport;
  expanded?: boolean;
}) {
  const { movements } = report;
  const today = todayJakarta();
  if (!movements || isFutureQuarter(report, today)) return null;
  const ongoing =
    quarterKey(report) === quarterKey(parseQuarter(undefined, today));
  const table = (
    <table className="w-full text-sm tabular-nums">
      <thead className="text-xs text-muted-foreground">
        <tr>
          <th scope="col" className="py-2 text-left">
            Perubahan
          </th>
          {[shiftQuarter(report, -1), report].map((q) => (
            <th key={quarterKey(q)} scope="col" className="pl-2 text-right">
              {expanded && q.year === report.year
                ? `Q${q.quarter}`
                : quarterLabel(q)}
              {q === report && ongoing
                ? ` s.d. ${new Date(`${today}T12:00:00Z`).toLocaleDateString("id-ID", { day: "numeric", month: "short" })}`
                : ""}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {categories.map(([key, label]) => (
          <tr key={key} className="border-t border-border/60">
            <th scope="row" className="py-3.5 text-left font-medium">
              {label}
            </th>
            <td className="text-right text-muted-foreground">
              {formatNumber(movements[key][1])}
            </td>
            <td className="text-right font-semibold text-primary">
              {formatNumber(movements[key][0])}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
  if (expanded)
    return (
      <Card className="min-w-0 gap-3 px-4 @min-[900px]/dashboard:px-6">
        <div className="flex min-w-0 items-center gap-1">
          <h2 className="text-lg font-semibold">Perubahan Pipeline</h2>
          <InfoHint label="Tentang Perubahan Pipeline">
            Setiap project dihitung sekali per kategori berdasarkan waktu
            perubahan, terlepas dari target close. Perubahan mata uang tidak
            dihitung sebagai perubahan nilai.
          </InfoHint>
        </div>
        {table}
      </Card>
    );
  return (
    <Disclosure
      className="glass-panel rounded-xl bg-card px-4 py-1 sm:px-6"
      label={
        <span className="flex flex-wrap items-baseline gap-x-3">
          <span>Perubahan Pipeline</span>
          <span className="text-xs font-medium text-muted-foreground">
            {quarterLabel(report)}
            {ongoing && " hingga hari ini"}
          </span>
        </span>
      }
    >
      {table}{" "}
      <p className="border-t border-border/60 py-3 text-xs text-muted-foreground">
        Setiap project dihitung sekali per kategori sesuai waktu perubahan yang
        tercatat, terlepas dari target close. Perubahan mata uang tidak dihitung
        sebagai kenaikan atau penurunan nilai.
        {ongoing && " Pembanding mencakup seluruh kuartal sebelumnya."}
      </p>
    </Disclosure>
  );
}
