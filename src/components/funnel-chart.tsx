import { FUNNEL_STATUS_LABELS } from "@shared/funnel-status";
import type { ReportSummary } from "@shared/types";
import { DataTooltip } from "@/components/charts/data-popup";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tooltip, TooltipTrigger } from "@/components/ui/tooltip";
import { LOST_STRIPE_BACKGROUND, VizLegend } from "@/components/viz";
import { STAGE_COLOR, STAGE_HEADERS, STAGE_PHASE } from "@/lib/report-stages";
import { ReportDrilldown, ReportLink } from "./report-drilldown";

const LEGEND = [
  {
    label: FUNNEL_STATUS_LABELS.above_funnel,
    style: { background: "var(--viz-above)" },
  },
  {
    label: FUNNEL_STATUS_LABELS.in_funnel,
    style: { background: "var(--viz-in)" },
  },
  {
    label: FUNNEL_STATUS_LABELS.commit,
    style: { background: "var(--viz-commit)" },
  },
  { label: STAGE_HEADERS.close_won, style: { background: "var(--viz-won)" } },
  {
    label: STAGE_HEADERS.close_lost,
    style: { background: LOST_STRIPE_BACKGROUND },
  },
];

function percentOfHandled(count: number, handled: number): string {
  if (handled === 0) return "–";
  return `${Math.round((count / handled) * 100)}%`;
}

export function FunnelChart({ report }: { report: ReportSummary }) {
  return (
    <div className="flex flex-col gap-3">
      <TeamFunnelChart report={report} includeClosed />
      <VizLegend items={LEGEND} />
    </div>
  );
}

export function TeamFunnelChart({
  report,
  includeClosed = false,
}: {
  report: ReportSummary;
  includeClosed?: boolean;
}) {
  const handled = report.kpi.projects_handled;
  const stages = includeClosed
    ? report.funnel
    : report.funnel.filter(
        ({ stage }) => stage !== "close_won" && stage !== "close_lost",
      );
  const max = Math.max(1, ...stages.map(({ count }) => count));
  return (
    <ul
      aria-label="Project per Stage"
      className="flex flex-1 flex-col justify-evenly"
    >
      {stages.map(({ stage, count }) => (
        <li key={stage} className="flex items-center gap-2">
          <Tooltip>
            <ReportDrilldown report={report} selection={{ stage }}>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  className="radar-action-row -mx-2 min-w-0 flex-1 px-2 min-h-10 text-left grid grid-cols-[minmax(0,6rem)_1fr_2.5rem] items-center gap-2 rounded-md text-xs control-focus @xl/dashboard:grid-cols-[8rem_1fr_4rem] @xl/dashboard:gap-4 @xl/dashboard:text-sm"
                >
                  <span className="text-deck-muted">
                    {STAGE_HEADERS[stage]}
                  </span>
                  <span aria-hidden="true">
                    <span
                      className="data-bar block h-3 rounded-full"
                      style={{
                        width: `${(100 * count) / max}%`,
                        background: includeClosed
                          ? (STAGE_COLOR[stage] ?? LOST_STRIPE_BACKGROUND)
                          : stage === "poc"
                            ? "var(--chart-1)"
                            : "var(--chart-2)",
                      }}
                    />
                  </span>
                  <span className="font-medium tabular-nums">
                    {count.toLocaleString("id-ID")}
                  </span>
                </button>
              </TooltipTrigger>
            </ReportDrilldown>
            <DataTooltip>
              <strong className="block">{STAGE_HEADERS[stage]}</strong>
              <span className="block">{STAGE_PHASE[stage]}</span>
              {count.toLocaleString("id-ID")} project
              {handled > 0 && <> ({percentOfHandled(count, handled)})</>}
            </DataTooltip>
          </Tooltip>
          <ReportLink report={report} selection={{ stage }} />
        </li>
      ))}
    </ul>
  );
}

/** Tampilan tabel Funnel: Stage, Fase, Project. */
export function FunnelTable({ report }: { report: ReportSummary }) {
  return (
    <div className="overflow-x-auto">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Stage</TableHead>
            <TableHead>Fase</TableHead>
            <TableHead className="text-right">Project</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {report.funnel.map((item) => (
            <TableRow key={item.stage} className="relative">
              <TableCell>
                <ReportDrilldown
                  report={report}
                  selection={{ stage: item.stage }}
                >
                  <button
                    type="button"
                    className="cursor-pointer text-left after:absolute after:inset-0 focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-ring"
                  >
                    {STAGE_HEADERS[item.stage]}
                  </button>
                </ReportDrilldown>
              </TableCell>
              <TableCell className="text-muted-foreground">
                {STAGE_PHASE[item.stage]}
              </TableCell>
              <TableCell className="text-right tabular-nums">
                {item.count}{" "}
                <ReportLink report={report} selection={{ stage: item.stage }} />
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}
