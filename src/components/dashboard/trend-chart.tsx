import type { ReportSummary } from "@shared/types";
import { Area, AreaChart, CartesianGrid, XAxis, YAxis } from "recharts";
import {
  type ChartConfig,
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
} from "@/components/ui/chart";
import { usePrefersReducedMotion } from "@/hooks/use-reduced-motion";

const config = {
  handled: { label: "Projects handled", color: "var(--deck-series-1)" },
  won: { label: "Close Won", color: "var(--deck-series-2)" },
} satisfies ChartConfig;

/** Close Won bergaris putus-putus supaya kedua seri tidak hanya dibedakan warna. */
const DASH: Record<keyof typeof config, string | undefined> = {
  handled: undefined,
  won: "6 4",
};

const monthFormat = new Intl.DateTimeFormat("id-ID", {
  month: "short",
  timeZone: "UTC",
});

function monthLabel(month: string): string {
  return monthFormat.format(new Date(`${month}-01T00:00:00Z`));
}

/**
 * Tren 6 bulan di deck gelap: Projects handled dan Close Won pada satu sumbu
 * (satuan sama, jumlah project). Legend selalu tampil, crosshair + tooltip
 * untuk nilai per bulan.
 */
export function TrendChart({ trend }: { trend: ReportSummary["trend"] }) {
  const reducedMotion = usePrefersReducedMotion();
  const data = trend.map((point) => ({
    label: monthLabel(point.month),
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
          {(Object.keys(config) as (keyof typeof config)[]).map((key) => (
            <li key={key} className="flex items-center gap-2">
              <svg aria-hidden="true" className="h-1 w-5" viewBox="0 0 20 4">
                <line
                  x1="0"
                  y1="2"
                  x2="20"
                  y2="2"
                  stroke={config[key].color}
                  strokeWidth={2}
                  strokeDasharray={DASH[key]}
                />
              </svg>
              {config[key].label}
            </li>
          ))}
        </ul>
      </div>
      <p className="sr-only">{summary}</p>
      <ChartContainer
        aria-hidden="true"
        config={config}
        className="aspect-auto h-44 w-full [&_.recharts-cartesian-axis-tick_text]:fill-deck-muted [&_.recharts-cartesian-grid_line]:stroke-deck-line"
      >
        <AreaChart data={data} margin={{ left: -20, right: 8, top: 8 }}>
          <defs>
            {(Object.keys(config) as (keyof typeof config)[]).map((key) => (
              <linearGradient
                key={key}
                id={`deck-fill-${key}`}
                x1="0"
                y1="0"
                x2="0"
                y2="1"
              >
                <stop
                  offset="0%"
                  stopColor={config[key].color}
                  stopOpacity={0.28}
                />
                <stop
                  offset="100%"
                  stopColor={config[key].color}
                  stopOpacity={0}
                />
              </linearGradient>
            ))}
          </defs>
          <CartesianGrid vertical={false} strokeDasharray="3 5" />
          <XAxis dataKey="label" tickLine={false} axisLine={false} />
          <YAxis allowDecimals={false} tickLine={false} axisLine={false} />
          <ChartTooltip
            cursor={{ stroke: "var(--deck-muted)", strokeDasharray: "3 3" }}
            content={<ChartTooltipContent />}
          />
          {(Object.keys(config) as (keyof typeof config)[]).map((key) => (
            <Area
              key={key}
              type="monotone"
              dataKey={key}
              stroke={`var(--color-${key})`}
              strokeWidth={2}
              strokeDasharray={DASH[key]}
              fill={`url(#deck-fill-${key})`}
              dot={false}
              activeDot={{ r: 4, strokeWidth: 2, stroke: "var(--deck)" }}
              isAnimationActive={!reducedMotion}
              animationDuration={900}
              animationEasing="ease-out"
            />
          ))}
        </AreaChart>
      </ChartContainer>
    </div>
  );
}
