import { FUNNEL_STATUS_LABELS } from "@shared/funnel-status";
import type { StageKey } from "@shared/stages";
import type { ReportSummary } from "@shared/types";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  LabelList,
  XAxis,
  YAxis,
} from "recharts";
import {
  type ChartConfig,
  ChartContainer,
  ChartTooltip,
} from "@/components/ui/chart";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  LOST_STRIPE_BACKGROUND,
  LostStripeDefs,
  useLostStripe,
  VizLegend,
} from "@/components/viz";
import { useIsMobile } from "@/hooks/use-mobile";
import { usePrefersReducedMotion } from "@/hooks/use-reduced-motion";
import { STAGE_COLOR, STAGE_PHASE } from "@/lib/report-stages";

const config = {
  count: { label: "Project" },
} satisfies ChartConfig;

type FunnelItem = ReportSummary["funnel"][number];

const LEGEND = [
  {
    label: FUNNEL_STATUS_LABELS.above_funnel,
    style: { background: "var(--viz-above)" },
  },
  {
    label: FUNNEL_STATUS_LABELS.in_funnel,
    style: { background: "var(--viz-in)" },
  },
  { label: "Commit", style: { background: "var(--viz-commit)" } },
  { label: "Close Won", style: { background: "var(--viz-won)" } },
  { label: "Close Lost", style: { background: LOST_STRIPE_BACKGROUND } },
];

function stageFill(stage: StageKey, lostFill: string): string {
  return STAGE_COLOR[stage] ?? lostFill;
}

function percentOfHandled(count: number, handled: number): string {
  if (handled === 0) return "–";
  return `${Math.round((count / handled) * 100)}%`;
}

function FunnelTooltip({
  active,
  payload,
  handled,
}: {
  active?: boolean;
  payload?: readonly { payload?: unknown }[];
  handled: number;
}) {
  const item = payload?.[0]?.payload as FunnelItem | undefined;
  if (!active || !item) return null;
  return (
    <div className="grid min-w-[10rem] gap-1 rounded-md bg-popover px-3 py-2 text-popover-foreground text-xs shadow-popover">
      <div className="font-medium">{item.label}</div>
      <div className="text-muted-foreground">{STAGE_PHASE[item.stage]}</div>
      <div className="flex justify-between gap-4">
        <span className="text-muted-foreground">Project</span>
        <span className="tabular-nums">{item.count}</span>
      </div>
      <div className="flex justify-between gap-4">
        <span className="text-muted-foreground">Persentase Project</span>
        <span className="tabular-nums">
          {percentOfHandled(item.count, handled)}
        </span>
      </div>
    </div>
  );
}

/**
 * Jumlah project per stage untuk periode terpilih (requirements 9.5), diwarnai
 * per fase. Setiap stage menghitung semua project yang pernah mencapainya.
 */
export function FunnelChart({
  funnel,
  handled,
}: {
  funnel: ReportSummary["funnel"];
  handled: number;
}) {
  const isMobile = useIsMobile();
  const lostStripe = useLostStripe();
  const reducedMotion = usePrefersReducedMotion();
  return (
    <div className="flex flex-col gap-3">
      <ChartContainer config={config} className="aspect-auto h-64 w-full">
        <BarChart
          accessibilityLayer
          data={funnel}
          layout="vertical"
          margin={{ left: 0, right: 28 }}
        >
          <LostStripeDefs id={lostStripe.id} />
          <CartesianGrid horizontal={false} strokeDasharray="3 4" />
          <YAxis
            type="category"
            dataKey="label"
            width={isMobile ? 92 : 110}
            tickLine={false}
            axisLine={false}
          />
          <XAxis
            type="number"
            allowDecimals={false}
            tickLine={false}
            axisLine={false}
          />
          <ChartTooltip
            cursor={false}
            content={(props) => <FunnelTooltip {...props} handled={handled} />}
          />
          <Bar
            dataKey="count"
            radius={0}
            maxBarSize={20}
            isAnimationActive={!reducedMotion}
            animationBegin={0}
            animationDuration={160}
            animationEasing="ease-out"
          >
            {funnel.map((item) => (
              <Cell
                key={item.stage}
                fill={stageFill(item.stage, lostStripe.fill)}
              />
            ))}
            <LabelList
              dataKey="count"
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

/** Tampilan tabel Funnel: Stage, Fase, Project. */
export function FunnelTable({ funnel }: { funnel: ReportSummary["funnel"] }) {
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
          {funnel.map((item) => (
            <TableRow key={item.stage}>
              <TableCell>{item.label}</TableCell>
              <TableCell className="text-muted-foreground">
                {STAGE_PHASE[item.stage]}
              </TableCell>
              <TableCell className="text-right tabular-nums">
                {item.count}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}
