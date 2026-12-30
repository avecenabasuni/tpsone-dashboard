import { todayJakarta } from "@shared/dates";
import { formatNumber } from "@shared/format";
import type { CommercialReport } from "@shared/types";
import { DataPopover } from "@/components/charts/data-popup";
import { InfoHint } from "@/components/info-hint";
import { Card } from "@/components/ui/card";
import { Disclosure } from "@/components/ui/disclosure";
import { Popover, PopoverTrigger } from "@/components/ui/popover";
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
          <tr key={key} className="relative border-t border-border/60">
            <th scope="row" className="py-3.5 text-left font-medium">
              <Popover>
                <PopoverTrigger className="control-focus cursor-pointer text-left after:absolute after:inset-0 after:z-10 after:rounded-md hover:after:bg-primary/5 focus-visible:after:ring-2 focus-visible:after:ring-ring data-[state=open]:after:bg-primary/5">
                  {label}
                </PopoverTrigger>
                <DataPopover
                  aria-label={label}
                  align="start"
                  className="grid gap-2 text-sm"
                >
                  <strong>{label}</strong>
                  {[shiftQuarter(report, -1), report].map((q, index) => (
                    <div
                      key={quarterKey(q)}
                      className="flex justify-between gap-3"
                    >
                      <span>
                        {quarterLabel(q)}
                        {index === 1 && ongoing && " hingga hari ini"}
                      </span>
                      <span className="shrink-0 font-semibold tabular-nums">
                        {formatNumber(movements[key][index === 0 ? 1 : 0])}{" "}
                        project
                      </span>
                    </div>
                  ))}
                  <p className="text-muted-foreground">
                    {movements[key][0] === movements[key][1]
                      ? "Jumlah project sama dengan kuartal sebelumnya."
                      : `${formatNumber(Math.abs(movements[key][0] - movements[key][1]))} project lebih ${movements[key][0] > movements[key][1] ? "banyak" : "sedikit"} dibandingkan kuartal sebelumnya.`}
                    {ongoing && " Kuartal sebelumnya dihitung penuh."}
                  </p>
                </DataPopover>
              </Popover>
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
