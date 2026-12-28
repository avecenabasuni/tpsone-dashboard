// Forecast per kuartal: bar bertumpuk Close Won + Commit + In Funnel (deal
// open dengan target close di kuartal itu) dengan garis putus-putus target.
// Satu mata uang per tampilan (digabung hanya lewat kurs target).
import { FUNNEL_STATUS_LABELS } from "@shared/funnel-status";
import type { InsightsResponse } from "@shared/types";
import {
  Bar,
  CartesianGrid,
  Cell,
  ComposedChart,
  LabelList,
  Line,
  XAxis,
  YAxis,
} from "recharts";
import {
  type ChartConfig,
  ChartContainer,
  ChartTooltip,
} from "@/components/ui/chart";
import { usePrefersReducedMotion } from "@/hooks/use-reduced-motion";
import { formatCompactMoney } from "@/lib/insights";

const config = {
  won: { label: "Close Won", color: "var(--viz-won)" },
  commit: { label: "Commit", color: "var(--viz-commit)" },
  in_funnel: { label: FUNNEL_STATUS_LABELS.in_funnel, color: "var(--viz-in)" },
  target: { label: "Target", color: "var(--foreground)" },
} satisfies ChartConfig;

type Point = {
  label: string;
  won: number;
  commit: number;
  in_funnel: number;
  target: number;
};

function ForecastTooltip({
  active,
  payload,
  currency,
}: {
  active?: boolean;
  payload?: readonly { payload?: Point }[];
  currency: "IDR" | "USD";
}) {
  const point = payload?.[0]?.payload;
  if (!active || !point) return null;
  const row = (label: string, value: number) => (
    <span className="flex justify-between gap-4 tabular-nums">
      <span className="opacity-70">{label}</span>
      {formatCompactMoney(value, currency)}
    </span>
  );
  return (
    <div className="flex min-w-44 flex-col gap-1 rounded-2xl bg-foreground px-3.5 py-2.5 text-background text-xs shadow-popover">
      <span className="font-medium">{point.label}</span>
      {row("Close Won", point.won)}
      {row("Commit", point.commit)}
      {row("Proyeksi Commit", point.won + point.commit)}
      {row(FUNNEL_STATUS_LABELS.in_funnel, point.in_funnel)}
      {row("Total Potensi", point.won + point.commit + point.in_funnel)}
      {point.target > 0 ? row("Target", point.target) : null}
    </div>
  );
}

export function QuarterForecast({
  insights,
  currency,
  selectedQuarter,
}: {
  insights: InsightsResponse;
  currency: "IDR" | "USD";
  selectedQuarter?: number;
}) {
  const reducedMotion = usePrefersReducedMotion();
  const pick = (pair: { idr: number; usd: number }) =>
    currency === "IDR" ? pair.idr : pair.usd;
  const fy = String(insights.year % 100).padStart(2, "0");
  const data = insights.quarters.map((q) => {
    const won = pick(q.won);
    const commit = pick(q.commit);
    const inFunnel = pick(q.in_funnel);
    const total = won + commit + inFunnel;
    // Attach the label to the highest visible segment, even for closed quarters.
    const top = inFunnel ? "in_funnel" : commit ? "commit" : "won";
    return {
      label: selectedQuarter ? `Q${q.quarter}` : `Q${q.quarter}-FY${fy}`,
      selected: q.quarter === selectedQuarter,
      total,
      [`${top}_label`]: total || null,
      won,
      commit,
      in_funnel: inFunnel,
      target: pick(q.target),
    };
  });
  const targeted = data.some((point) => point.target > 0);
  const summary = data
    .map(
      (d) =>
        `${d.label}${d.selected ? " terpilih" : ""}: Close Won ${formatCompactMoney(d.won, currency)}, Commit ${formatCompactMoney(d.commit, currency)}, In Funnel ${formatCompactMoney(d.in_funnel, currency)}, total potensi ${formatCompactMoney(d.total, currency)}, target ${formatCompactMoney(d.target, currency)}`,
    )
    .join("; ");

  return (
    <div className="@container/forecast flex flex-1 flex-col gap-3 px-2">
      <ul className="flex flex-wrap gap-x-5 gap-y-1 text-muted-foreground text-xs">
        {(["won", "commit", "in_funnel"] as const).map((key) => (
          <li key={key} className="flex items-center gap-2">
            <span
              aria-hidden="true"
              className="h-3.5 w-1.5 rounded-sm"
              style={{ background: config[key].color }}
            />
            {config[key].label}
          </li>
        ))}
        {targeted ? (
          <li className="flex items-center gap-2">
            <svg aria-hidden="true" className="h-1 w-5" viewBox="0 0 20 4">
              <line
                x1="0"
                y1="2"
                x2="20"
                y2="2"
                stroke="var(--foreground)"
                strokeWidth={2}
                strokeDasharray="5 3"
              />
            </svg>
            Target
          </li>
        ) : null}
      </ul>
      <p className="sr-only">{summary}</p>
      <ChartContainer
        aria-hidden="true"
        config={config}
        className={
          selectedQuarter
            ? "aspect-auto h-52 w-full @min-[460px]/forecast:h-48"
            : "aspect-auto min-h-60 w-full flex-1"
        }
      >
        <ComposedChart
          accessibilityLayer={false}
          data={data}
          margin={{ left: 0, right: 4, top: selectedQuarter ? 24 : 8 }}
        >
          <CartesianGrid vertical={false} strokeDasharray="3 3" />
          <XAxis dataKey="label" tickLine={false} axisLine={false} />
          <YAxis
            tickLine={false}
            axisLine={false}
            width={76}
            tickFormatter={(value: number) =>
              formatCompactMoney(value, currency)
            }
          />
          <ChartTooltip
            cursor={{ fill: "var(--muted)", opacity: 0.5 }}
            content={<ForecastTooltip currency={currency} />}
          />
          {(["won", "commit", "in_funnel"] as const).map((key) => (
            <Bar
              key={key}
              dataKey={key}
              stackId="forecast"
              fill={config[key].color}
              stroke="var(--card-solid, var(--background))"
              strokeWidth={2}
              radius={0}
              isAnimationActive={!reducedMotion}
              animationBegin={0}
              animationDuration={160}
            >
              {selectedQuarter &&
                data.map((point) => (
                  <Cell
                    key={point.label}
                    fillOpacity={point.selected ? 1 : 0.65}
                  />
                ))}
              {selectedQuarter && (
                <LabelList
                  dataKey={`${key}_label`}
                  position="top"
                  className="hidden @min-[360px]/forecast:block fill-foreground text-xs"
                  formatter={(value: unknown) =>
                    value == null
                      ? ""
                      : formatCompactMoney(Number(value), currency)
                  }
                />
              )}
            </Bar>
          ))}
          {targeted ? (
            <Line
              dataKey="target"
              type="step"
              stroke="var(--foreground)"
              strokeWidth={2}
              strokeDasharray="5 3"
              dot={{ r: 3, fill: "var(--foreground)" }}
              isAnimationActive={!reducedMotion}
              animationBegin={0}
              animationDuration={160}
            />
          ) : null}
        </ComposedChart>
      </ChartContainer>
    </div>
  );
}
