import type { ReportBreakdownRow, TenantRef } from "@shared/types";
import {
  Bar,
  BarChart,
  CartesianGrid,
  LabelList,
  matchByDataKey,
  XAxis,
  YAxis,
} from "recharts";
import {
  type ChartConfig,
  ChartContainer,
  ChartTooltip,
  chartMotion,
} from "@/components/ui/chart";
import {
  LOST_STRIPE_BACKGROUND,
  LostStripeDefs,
  useLostStripe,
  VizLegend,
} from "@/components/viz";
import { useMultiTenant } from "@/hooks/use-multi-tenant";
import { usePrefersReducedMotion } from "@/hooks/use-reduced-motion";
import { REPORT_LABELS } from "@/lib/dashboard-labels";

const config = {
  open: { label: "Tanpa Close Won atau Close Lost" },
  won: { label: REPORT_LABELS.close_won },
  lost: { label: REPORT_LABELS.close_lost },
} satisfies ChartConfig;

const LEGEND = [
  { label: config.open.label, style: { background: "var(--viz-in)" } },
  { label: config.won.label, style: { background: "var(--viz-won)" } },
  { label: config.lost.label, style: { background: LOST_STRIPE_BACKGROUND } },
];

const ROW_HEIGHT = 32;
const CHART_PADDING = 40;

type Datum = {
  rowId: string;
  name: string;
  handled: number;
  open: number;
  won: number;
  lost: number;
  winRate: string;
};

function winRateText(won: number, lost: number): string {
  if (won + lost === 0) return "–";
  return (won / (won + lost)).toLocaleString("id-ID", {
    style: "percent",
    maximumFractionDigits: 1,
  });
}

function SegmentTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: readonly {
    payload?: unknown;
    dataKey?: unknown;
    value?: unknown;
  }[];
}) {
  const entry = payload?.[0];
  const datum = entry?.payload as Datum | undefined;
  if (!active || !entry || !datum) return null;
  const key = String(entry.dataKey ?? "");
  return (
    <div className="grid min-w-[10rem] gap-1 rounded-lg glass-popup bg-popover px-3 py-2 text-popover-foreground text-xs shadow-popover">
      <div className="font-medium">{datum.name}</div>
      <div className="flex justify-between gap-4">
        <span className="text-muted-foreground">
          {key === "open" || key === "won" || key === "lost"
            ? config[key].label
            : "Project"}
        </span>
        <span className="tabular-nums">{String(entry.value)}</span>
      </div>
      <div className="flex justify-between gap-4">
        <span className="text-muted-foreground">
          {REPORT_LABELS.projects_handled}
        </span>
        <span className="tabular-nums">{datum.handled}</span>
      </div>
    </div>
  );
}

/**
 * Project per TPS: Masih jalan, Close Won, dan Close Lost bertumpuk, total =
 * projects handled. Stage lain tidak ditumpuk karena satu project bisa
 * melewati beberapa stage.
 */
export function BreakdownChart({
  rows,
  max,
}: {
  max?: number;
  rows: (ReportBreakdownRow & { tenant?: TenantRef })[];
}) {
  const multiTenant = useMultiTenant();
  const data: Datum[] = rows.map((row) => {
    const won = row.stages.close_won;
    const lost = row.stages.close_lost;
    return {
      rowId: `${row.tenant?.id ?? ""}:${row.personnel.id}`,
      // Orang yang sama bisa muncul di dua Tim: nama Tim membedakan barisnya.
      name:
        multiTenant && row.tenant
          ? `${row.personnel.short_name} (${row.tenant.name})`
          : row.personnel.short_name,
      handled: row.projects_handled,
      open: Math.max(0, row.projects_handled - won - lost),
      won,
      lost,
      winRate: winRateText(won, lost),
    };
  });
  const lostStripe = useLostStripe();
  const reducedMotion = usePrefersReducedMotion();

  return (
    <div className="flex flex-col gap-3">
      <div className="flex justify-end pr-1 text-muted-foreground text-xs">
        {REPORT_LABELS.win_rate}
      </div>
      <ChartContainer
        config={config}
        className="aspect-auto w-full"
        style={{ height: data.length * ROW_HEIGHT + CHART_PADDING }}
      >
        <BarChart
          accessibilityLayer
          data={data}
          layout="vertical"
          margin={{ left: 0, right: 12, top: 0, bottom: 0 }}
        >
          <LostStripeDefs id={lostStripe.id} />
          <CartesianGrid horizontal={false} strokeDasharray="3 4" />
          <YAxis
            yAxisId="name"
            type="category"
            dataKey="name"
            width={96}
            tickLine={false}
            axisLine={false}
          />
          <YAxis
            yAxisId="rate"
            orientation="right"
            type="category"
            dataKey="winRate"
            width={48}
            tickLine={false}
            axisLine={false}
            className="tabular-nums"
          />
          <XAxis
            type="number"
            domain={[0, Math.max(1, max ?? 0)]}
            allowDecimals={false}
            tickLine={false}
            axisLine={false}
          />
          <ChartTooltip
            isAnimationActive={false}
            cursor={false}
            shared={false}
            content={(props) => <SegmentTooltip {...props} />}
          />
          <Bar
            yAxisId="name"
            dataKey="open"
            stackId="tps"
            fill="var(--viz-in)"
            maxBarSize={20}
            isAnimationActive={!reducedMotion}
            {...chartMotion}
            animationMatchBy={matchByDataKey("rowId")}
          />
          <Bar
            yAxisId="name"
            dataKey="won"
            stackId="tps"
            fill="var(--viz-won)"
            maxBarSize={20}
            isAnimationActive={!reducedMotion}
            {...chartMotion}
            animationMatchBy={matchByDataKey("rowId")}
          />
          <Bar
            yAxisId="name"
            dataKey="lost"
            stackId="tps"
            fill={lostStripe.fill}
            radius={0}
            maxBarSize={20}
            isAnimationActive={!reducedMotion}
            {...chartMotion}
            animationMatchBy={matchByDataKey("rowId")}
          >
            <LabelList
              dataKey="handled"
              position="right"
              className="fill-foreground text-xs"
            />
          </Bar>
        </BarChart>
      </ChartContainer>
      <VizLegend items={LEGEND} />
    </div>
  );
}
