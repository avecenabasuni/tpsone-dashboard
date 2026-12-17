import type { ReportSummary } from "@shared/types";
import { useId } from "react";
import { Area, AreaChart, CartesianGrid, XAxis, YAxis } from "recharts";
import {
  type ChartConfig,
  ChartContainer,
  ChartTooltip,
} from "@/components/ui/chart";
import { usePrefersReducedMotion } from "@/hooks/use-reduced-motion";

const config = {
  handled: { label: "Projects handled", color: "var(--brand-bright)" },
  won: { label: "Close Won", color: "var(--deck-foreground)" },
} satisfies ChartConfig;

const monthFormat = new Intl.DateTimeFormat("id-ID", {
  month: "short",
  timeZone: "UTC",
});
const monthLongFormat = new Intl.DateTimeFormat("id-ID", {
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});

function monthDate(month: string): Date {
  return new Date(`${month}-01T00:00:00Z`);
}

type Point = { label: string; full: string; handled: number; won: number };

/** Tooltip pill gelap mengambang (kebalikan warna permukaan). */
function TrendTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: readonly { payload?: Point }[];
}) {
  const point = payload?.[0]?.payload;
  if (!active || !point) return null;
  return (
    <div className="flex flex-col gap-1 rounded-2xl bg-foreground px-3.5 py-2.5 text-background text-xs shadow-popover">
      <span className="opacity-70">{point.full}</span>
      <span className="flex items-baseline gap-1.5">
        <span className="font-light text-xl tabular-nums leading-none">
          {point.handled}
        </span>
        project
      </span>
      <span className="tabular-nums opacity-80">{point.won} close won</span>
    </div>
  );
}

/**
 * Tren 6 bulan di deck: Projects handled (garis spektrum dengan arsiran) dan
 * Close Won (garis putus-putus tinta) pada satu sumbu, satuannya sama (jumlah
 * project). Warna spektrum dekorasi; seri dibedakan oleh pola garis dan
 * legenda. Crosshair + tooltip untuk nilai per bulan.
 */
export function TrendChart({ trend }: { trend: ReportSummary["trend"] }) {
  const reducedMotion = usePrefersReducedMotion();
  const uid = useId().replace(/:/g, "");
  const strokeId = `trend-stroke-${uid}`;
  const hatchId = `trend-hatch-${uid}`;
  const data: Point[] = trend.map((point) => ({
    label: monthFormat.format(monthDate(point.month)),
    full: monthLongFormat.format(monthDate(point.month)),
    handled: point.kpi.projects_handled,
    won: point.kpi.close_won,
  }));

  const summary = `Tren 6 bulan terakhir. ${data
    .map((d) => `${d.label}: ${d.handled} project, ${d.won} close won`)
    .join("; ")}.`;

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-x-5 gap-y-1 text-deck-muted text-xs">
        <span>6 bulan terakhir</span>
        <ul className="flex flex-wrap gap-x-5 gap-y-1">
          <li className="flex items-center gap-2">
            <span
              aria-hidden="true"
              className="spectrum h-1 w-5 rounded-full"
            />
            {config.handled.label}
          </li>
          <li className="flex items-center gap-2">
            <svg aria-hidden="true" className="h-1 w-5" viewBox="0 0 20 4">
              <line
                x1="0"
                y1="2"
                x2="20"
                y2="2"
                stroke="var(--deck-foreground)"
                strokeWidth={2}
                strokeDasharray="6 4"
              />
            </svg>
            {config.won.label}
          </li>
        </ul>
      </div>
      <p className="sr-only">{summary}</p>
      <ChartContainer
        aria-hidden="true"
        config={config}
        className="aspect-auto h-44 w-full [&_.recharts-cartesian-axis-tick_text]:fill-deck-muted [&_.recharts-cartesian-grid_line]:stroke-deck-line"
      >
        <AreaChart
          accessibilityLayer={false}
          data={data}
          margin={{ left: -20, right: 8, top: 8 }}
        >
          <defs>
            {/* userSpaceOnUse: tetap terlihat walau garisnya datar (tinggi bbox 0). */}
            <linearGradient
              id={strokeId}
              gradientUnits="userSpaceOnUse"
              x1="0"
              y1="0"
              x2="100%"
              y2="0"
            >
              <stop offset="0%" stopColor="var(--spectrum-1)" />
              <stop offset="34%" stopColor="var(--spectrum-2)" />
              <stop offset="68%" stopColor="var(--spectrum-3)" />
              <stop offset="100%" stopColor="var(--spectrum-4)" />
            </linearGradient>
            <pattern
              id={hatchId}
              width="7"
              height="7"
              patternUnits="userSpaceOnUse"
              patternTransform="rotate(45)"
            >
              <line
                x1="0"
                y1="0"
                x2="0"
                y2="7"
                stroke="var(--spectrum-3)"
                strokeOpacity={0.22}
                strokeWidth={2}
              />
            </pattern>
          </defs>
          <CartesianGrid vertical={false} strokeDasharray="3 5" />
          <XAxis dataKey="label" tickLine={false} axisLine={false} />
          <YAxis allowDecimals={false} tickLine={false} axisLine={false} />
          <ChartTooltip
            cursor={{ stroke: "var(--deck-muted)", strokeDasharray: "3 3" }}
            content={<TrendTooltip />}
          />
          <Area
            type="monotone"
            dataKey="handled"
            stroke={`url(#${strokeId})`}
            strokeWidth={2.5}
            fill={`url(#${hatchId})`}
            dot={false}
            activeDot={{
              r: 4.5,
              strokeWidth: 2,
              stroke: "var(--deck)",
              fill: "var(--deck-foreground)",
            }}
            isAnimationActive={!reducedMotion}
            animationDuration={900}
            animationEasing="ease-out"
          />
          <Area
            type="monotone"
            dataKey="won"
            stroke="var(--deck-foreground)"
            strokeOpacity={0.7}
            strokeWidth={2}
            strokeDasharray="6 4"
            fill="transparent"
            dot={false}
            activeDot={{
              r: 4,
              strokeWidth: 2,
              stroke: "var(--deck)",
              fill: "var(--deck-foreground)",
            }}
            isAnimationActive={!reducedMotion}
            animationDuration={900}
            animationEasing="ease-out"
          />
        </AreaChart>
      </ChartContainer>
    </div>
  );
}
