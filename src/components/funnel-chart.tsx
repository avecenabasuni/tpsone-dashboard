import { FUNNEL_STATUS_LABELS } from "@shared/funnel-status";
import type { StageKey } from "@shared/stages";
import type { ReportSummary } from "@shared/types";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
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
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import {
  LOST_STRIPE_BACKGROUND,
  LostStripeDefs,
  useLostStripe,
  VizLegend,
} from "@/components/viz";
import { useIsMobile } from "@/hooks/use-mobile";
import { usePrefersReducedMotion } from "@/hooks/use-reduced-motion";
import { STAGE_COLOR, STAGE_HEADERS, STAGE_PHASE } from "@/lib/report-stages";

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
    <div className="grid min-w-[10rem] gap-1 rounded-lg glass-popup bg-popover px-3 py-2 text-popover-foreground text-xs shadow-popover">
      <div className="font-medium">{STAGE_HEADERS[item.stage]}</div>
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
            dataKey="stage"
            tickFormatter={(stage: StageKey) => STAGE_HEADERS[stage]}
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
            isAnimationActive={false}
            cursor={false}
            content={(props) => <FunnelTooltip {...props} handled={handled} />}
          />
          <Bar
            dataKey="count"
            radius={0}
            maxBarSize={20}
            isAnimationActive={!reducedMotion}
            {...chartMotion}
            animationMatchBy={matchByDataKey("stage")}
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

/** Close Won dan Close Lost sudah tampil di sebelah grafik dan tetap ada di tabel. */
export function TeamFunnelChart({
  funnel,
  handled,
}: {
  funnel: ReportSummary["funnel"];
  handled: number;
}) {
  const stages = funnel.filter(
    ({ stage }) => stage !== "close_won" && stage !== "close_lost",
  );
  const max = Math.max(1, ...stages.map(({ count }) => count));
  return (
    <ul
      aria-label="Project per Stage"
      className="flex flex-1 flex-col justify-evenly"
    >
      {stages.map(({ stage, count }) => (
        <li key={stage}>
          <Tooltip>
            <TooltipTrigger asChild>
              <div
                // biome-ignore lint/a11y/noNoninteractiveTabindex: pembaca keyboard dapat memeriksa fase dan persentase tiap stage.
                tabIndex={0}
                className="grid min-h-9 grid-cols-[minmax(0,6rem)_1fr_2.5rem] items-center gap-2 rounded-md text-xs control-focus @xl/dashboard:grid-cols-[8rem_1fr_4rem] @xl/dashboard:gap-4 @xl/dashboard:text-sm"
              >
                <span className="text-deck-muted">{STAGE_HEADERS[stage]}</span>
                <span aria-hidden="true">
                  <span
                    className="data-bar block h-3 rounded-full"
                    style={{
                      width: `${(100 * count) / max}%`,
                      background:
                        stage === "poc" ? "var(--chart-1)" : "var(--chart-2)",
                    }}
                  />
                </span>
                <span className="font-medium tabular-nums">
                  {count.toLocaleString("id-ID")}
                </span>
              </div>
            </TooltipTrigger>
            <TooltipContent>
              <span className="block">{STAGE_PHASE[stage]}</span>
              {count.toLocaleString("id-ID")} project
              {handled > 0 && <> ({percentOfHandled(count, handled)})</>}
            </TooltipContent>
          </Tooltip>
        </li>
      ))}
    </ul>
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
              <TableCell>{STAGE_HEADERS[item.stage]}</TableCell>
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
