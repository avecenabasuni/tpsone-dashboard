import { formatNumber, formatRupiah, formatUsd } from "@shared/format";
import type { StageKey } from "@shared/stages";
import type { ReportKpi, ReportSummary } from "@shared/types";
import { Link } from "@tanstack/react-router";
import { ArrowUpRight } from "lucide-react";
import { createContext, type ReactElement, useContext } from "react";
import { REPORT_LABELS } from "@/lib/dashboard-labels";
import { monthLabel } from "@/lib/report-month";
import { STAGE_HEADERS, STAGE_PHASE } from "@/lib/report-stages";
import { ProfileName } from "./member-profile";
import { PanelAvatar, panelBody } from "./panel-patterns";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "./ui/sheet";

type Metric = keyof typeof REPORT_LABELS;
type Selection = { metric: Metric } | { stage: StageKey };
export const ReportScope = createContext<{ tps?: string; team?: "tps" | "ps" }>(
  {},
);
export function ReportLink({
  report,
  selection,
}: {
  report: ReportSummary;
  selection: Selection;
}) {
  const scope = useContext(ReportScope);
  const key = "metric" in selection ? selection.metric : selection.stage;
  const label =
    "metric" in selection
      ? REPORT_LABELS[selection.metric]
      : STAGE_HEADERS[selection.stage];
  const title = `Buka Funnel untuk ${label}, ${monthLabel(report.month)}`;
  return (
    <Link
      to="/funnel"
      search={{ ...scope, report_filter: report.month + ":" + key }}
      title={title}
      aria-label={title}
      className="control-focus relative z-20 inline-flex size-8 shrink-0 items-center justify-center rounded-lg text-link hover:bg-control-hover"
    >
      <ArrowUpRight aria-hidden className="size-4" />
    </Link>
  );
}
const descriptions: Record<Metric, string> = {
  projects_handled: "Project yang dibuat atau mencapai stage pada periode ini.",
  poc: "Project yang masuk tahap POC pada periode ini.",
  bundle:
    "Project yang ditangani pada periode ini dan memiliki sedikitnya dua produk.",
  pipeline_count:
    "Project yang ditangani pada periode ini dan masih aktif hari ini.",
  close_won: "Project yang mencapai Close Won pada periode ini.",
  close_lost: "Project yang mencapai Close Lost pada periode ini.",
  win_rate:
    "Persentase Close Won dari seluruh deal yang mencapai Close Won atau Close Lost pada periode ini.",
};
function display(kpi: ReportKpi, key: Metric) {
  const value = kpi[key];
  if (value === null) return "Belum ada deal yang ditutup";
  return key === "win_rate"
    ? value.toLocaleString("id-ID", {
        style: "percent",
        maximumFractionDigits: 1,
      })
    : formatNumber(value);
}
export const metricTarget =
  "relative -mx-1.5 rounded-lg px-1.5 hover:bg-control-hover focus-within:bg-control-hover";
export function MetricLabel({
  report,
  metric,
}: {
  report: ReportSummary;
  metric: Metric;
}) {
  return (
    <span className="flex items-center gap-1">
      <ReportDrilldown report={report} selection={{ metric }}>
        <button
          type="button"
          className="cursor-pointer text-left after:absolute after:inset-0 after:z-10 after:rounded-lg focus-visible:after:ring-2 focus-visible:after:ring-ring"
        >
          {REPORT_LABELS[metric]}
          <span className="sr-only">, lihat rincian</span>
        </button>
      </ReportDrilldown>
      <ReportLink report={report} selection={{ metric }} />
    </span>
  );
}
export function ReportDrilldown({
  report,
  selection,
  children,
}: {
  report: ReportSummary;
  selection: Selection;
  children: ReactElement;
}) {
  return (
    <Sheet>
      <SheetTrigger asChild>{children}</SheetTrigger>
      <SheetContent className="gap-0 overflow-y-auto sm:max-w-lg">
        <Details report={report} selection={selection} />
      </SheetContent>
    </Sheet>
  );
}
function Details({
  report,
  selection,
}: {
  report: ReportSummary;
  selection: Selection;
}) {
  const { kpi } = report;
  const metric = "metric" in selection ? selection.metric : undefined;
  const stage =
    "stage" in selection
      ? selection.stage
      : metric === "poc" || metric === "close_won" || metric === "close_lost"
        ? metric
        : undefined;
  const count = report.funnel.find((item) => item.stage === stage)?.count ?? 0;
  const title =
    "metric" in selection
      ? REPORT_LABELS[selection.metric]
      : STAGE_HEADERS[selection.stage];
  const people = report.breakdown.rows
    .map((row) => ({
      ...row,
      count: stage ? row.stages[stage] : row.projects_handled,
    }))
    .filter((row) => row.count > 0)
    .sort((a, b) => b.count - a.count);
  return (
    <>
      <SheetHeader className="panel-cover">
        <SheetTitle>{title}</SheetTitle>
        <SheetDescription>{monthLabel(report.month)}</SheetDescription>
        <div className="mt-2 flex flex-wrap items-center gap-1">
          <p className="text-2xl font-semibold tabular-nums">
            {metric ? display(kpi, metric) : formatNumber(count)}
          </p>
          <ReportLink report={report} selection={selection} />
        </div>
      </SheetHeader>
      <div className={panelBody}>
        <p className="text-muted-foreground">
          {metric
            ? metric === "projects_handled" && report.month === "ALL"
              ? "Semua project dalam cakupan laporan."
              : descriptions[metric]
            : "stage" in selection &&
              `Project yang mencapai ${title} (${STAGE_PHASE[selection.stage]}) pada periode ini, termasuk yang sudah berpindah stage.`}
        </p>
        {metric === "win_rate" && (
          <dl className="space-y-2">
            {(["close_won", "close_lost"] as const).map((key) => (
              <div
                key={key}
                className="flex flex-wrap justify-between gap-x-3 gap-y-1"
              >
                <dt>{REPORT_LABELS[key]}</dt>
                <dd className="font-semibold tabular-nums">
                  {formatNumber(kpi[key])}
                </dd>
              </div>
            ))}
          </dl>
        )}
        {metric === "pipeline_count" && (
          <section>
            <h3 className="mb-2 text-base font-semibold">
              Nilai Pipeline Aktif
            </h3>
            <p className="tabular-nums">
              {formatRupiah(kpi.pipeline_value_idr)}
            </p>
            <p className="tabular-nums">{formatUsd(kpi.pipeline_value_usd)}</p>
          </section>
        )}
        {(stage || metric === "projects_handled") && (
          <section>
            <h3 className="mb-2 text-base font-semibold">Project per PIC</h3>
            {people.length ? (
              <ul className="space-y-1">
                {people.map(({ personnel, tenant, count }) => (
                  <li
                    key={tenant.id + ":" + personnel.id}
                    className="radar-action-row panel-person-action relative -mx-2 flex items-center gap-3 p-2"
                  >
                    <PanelAvatar name={personnel.full_name} />
                    <div className="min-w-0 flex-1">
                      <ProfileName person={personnel} />
                      <span className="mt-1 block text-xs text-muted-foreground">
                        {tenant.name}
                      </span>
                    </div>
                    <span className="font-semibold tabular-nums">
                      {formatNumber(count)}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-muted-foreground">
                Belum ada rincian per PIC untuk periode ini.
              </p>
            )}
          </section>
        )}
        {metric && !!report.by_tenant?.length && (
          <section>
            <h3 className="mb-2 text-base font-semibold">Rincian per Tim</h3>
            <dl className="space-y-2">
              {report.by_tenant.map(({ tenant, kpi }) => (
                <div
                  key={tenant.id}
                  className="flex flex-wrap justify-between gap-x-3 gap-y-1"
                >
                  <dt>{tenant.name}</dt>
                  <dd className="text-right font-medium tabular-nums">
                    {display(kpi, metric)}
                  </dd>
                </div>
              ))}
            </dl>
          </section>
        )}
        {metric && report.trend.length > 0 && (
          <section>
            <h3 className="mb-2 text-base font-semibold">Tren Bulanan</h3>
            {metric === "pipeline_count" && (
              <p className="mb-2 text-xs text-muted-foreground">
                Angka bulan sebelumnya mengikuti status project saat ini.
              </p>
            )}
            <dl className="space-y-2">
              {report.trend.map(({ month, kpi }) => (
                <div
                  key={month}
                  className="flex flex-wrap justify-between gap-x-3 gap-y-1"
                >
                  <dt>{monthLabel(month)}</dt>
                  <dd className="text-right font-medium tabular-nums">
                    {display(kpi, metric)}
                  </dd>
                </div>
              ))}
            </dl>
          </section>
        )}
      </div>
    </>
  );
}
