import type { ReportSummary } from "@shared/types";
import { ArrowRight, ChevronDown } from "lucide-react";
import { useId, useState } from "react";
import { FocusPoint } from "@/components/focus-point";
import { Card } from "@/components/ui/card";
import { REPORT_LABELS } from "@/lib/dashboard-labels";
import { monthLabel } from "@/lib/report-month";

type Metric = "projects_handled" | "close_won" | "win_rate" | "pipeline_count";
const options: { value: Metric; label: string }[] = [
  {
    value: "projects_handled",
    label: `${REPORT_LABELS.projects_handled} per Bulan`,
  },
  { value: "close_won", label: `${REPORT_LABELS.close_won} per Bulan` },
  { value: "win_rate", label: `${REPORT_LABELS.win_rate} per Bulan` },
  {
    value: "pipeline_count",
    label: `${REPORT_LABELS.pipeline_count} per Bulan`,
  },
];

type TrendNavigation = {
  month: string;
  onMonthChange: (month: string) => void;
};

export function PersonalTrend({
  trend,
  month,
  onMonthChange,
}: { trend: ReportSummary["trend"] } & TrendNavigation) {
  const [metric, setMetric] = useState<Metric>("projects_handled");
  const points = trend?.slice(-6) ?? [];
  const first = points[0];
  const last = points.at(-1);
  if (!first || !last)
    return (
      <Card className="p-5">
        <h2 className="font-semibold text-lg">Tren Kinerja</h2>
        <p className="text-sm text-muted-foreground">Belum ada data tren.</p>
      </Card>
    );
  const range = (month: string) => monthLabel(month).slice(0, 3);
  const rate = metric === "win_rate";
  const max = rate
    ? 1
    : Math.max(1, ...points.map(({ kpi }) => kpi[metric] ?? 0));
  const caption =
    metric === "pipeline_count"
      ? "Project yang ditangani tiap bulan dan masih aktif hari ini. Satu project bisa muncul di beberapa bulan."
      : rate && points.some(({ kpi }) => kpi.win_rate === null)
        ? "Tanda – berarti tidak ada deal yang ditutup sebagai Close Won atau Close Lost pada bulan tersebut."
        : null;
  return (
    <Card className="min-w-0 gap-0 rounded-[18px] px-4 py-5 @min-[840px]/dashboard:px-6 @min-[840px]/dashboard:py-6">
      <div className="flex flex-wrap items-center justify-between gap-x-2">
        <h2 className="font-semibold text-lg tracking-tight">Tren Kinerja</h2>
        <p className="text-xs text-muted-foreground">
          {range(first.month)}
          {first.month.slice(0, 4) !== last.month.slice(0, 4)
            ? ` ${first.month.slice(0, 4)}`
            : ""}
          –{range(last.month)} {last.month.slice(0, 4)}
        </p>
      </div>
      <label className="relative -my-1 self-start">
        <select
          aria-label="Metrik Tren Kinerja"
          className="h-9 appearance-none bg-transparent pr-6 text-xs text-muted-foreground control-focus cursor-pointer hover:text-primary"
          value={metric}
          onChange={(e) => setMetric(e.target.value as Metric)}
        >
          {options.map(({ value, label }) => (
            <option key={value} className="bg-popover" value={value}>
              {label}
            </option>
          ))}
        </select>
        <ChevronDown
          className="pointer-events-none absolute top-2.5 right-1 size-4 text-muted-foreground"
          aria-hidden
        />
      </label>
      <TrendPlot
        key={first.month + last.month + metric}
        month={month}
        onMonthChange={onMonthChange}
        points={points}
        metric={metric}
        max={max}
      />
      {caption && (
        <p className="mt-3 text-xs text-muted-foreground">{caption}</p>
      )}
    </Card>
  );
}

function TrendPlot({
  month: reportMonth,
  onMonthChange,
  points,
  metric,
  max,
}: {
  points: ReportSummary["trend"];
  metric: Metric;
  max: number;
} & TrendNavigation) {
  const id = useId();
  const [selected, select] = useState(points.length - 1);
  const series = points.map(({ month, kpi }, index) => {
    const value = kpi[metric];
    const text =
      value === null
        ? "–"
        : metric === "win_rate"
          ? `${Math.round(value * 100)}%`
          : value.toLocaleString("id-ID");
    return {
      month,
      label: monthLabel(month),
      text,
      value,
      x: points.length === 1 ? 50 : (index * 100) / (points.length - 1),
      y: 100 - (100 * (value ?? 0)) / max,
    };
  });
  const current = series[selected];
  const midpoint = metric === "win_rate" ? 0.5 : Math.ceil(max / 2);
  if (!current) return null;
  return (
    <>
      <div
        role="radiogroup"
        aria-label="Bulan pada Tren Kinerja"
        className={`relative mt-11 mr-3 h-42 sm:h-52 [--plot:8.5rem] sm:[--plot:10.5rem] ${metric === "win_rate" || max >= 100 ? "ml-12" : "ml-8 sm:ml-10"}`}
      >
        {[0, midpoint, max]
          .filter((tick, i, ticks) => ticks.indexOf(tick) === i)
          .map((tick) => (
            <span
              aria-hidden
              key={tick}
              className="absolute right-full mr-4 text-xs text-muted-foreground -translate-y-1/2"
              style={{ top: `calc(var(--plot) * ${1 - tick / max})` }}
            >
              {metric === "win_rate" ? `${tick * 100}%` : tick}
            </span>
          ))}
        <svg
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-(--plot) w-full text-primary"
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
        >
          <defs>
            <linearGradient
              gradientUnits="userSpaceOnUse"
              id={id}
              x1="0"
              y1="0"
              x2="0"
              y2="100"
            >
              <stop stopColor="currentColor" stopOpacity=".17" />
              <stop offset="1" stopColor="currentColor" stopOpacity=".02" />
            </linearGradient>
          </defs>
          <path
            stroke="currentColor"
            strokeOpacity=".13"
            vectorEffect="non-scaling-stroke"
            d={`M0 0H100 M0 ${100 - (100 * midpoint) / max}H100 M0 100H100`}
          />
          {series.map(({ x, y, value, month }, i) => {
            const prev = series[i - 1];
            if (!prev || value === null || prev.value === null) return null;
            const segment = `M${prev.x} ${prev.y} L${x} ${y}`;
            return (
              <g key={month}>
                <path fill={`url(#${id})`} d={`${segment} V100 H${prev.x} Z`} />
                <path
                  d={segment}
                  stroke="currentColor"
                  strokeWidth="2.5"
                  vectorEffect="non-scaling-stroke"
                  strokeLinecap="round"
                />
              </g>
            );
          })}
        </svg>
        {series.map(({ month, label, value, text, y, x }, i) => (
          <label
            key={month}
            style={{
              left: `${x}%`,
              width: `min(44px,${100 / points.length}%)`,
            }}
            className="absolute top-0 bottom-0 flex -translate-x-1/2 cursor-pointer items-end justify-center text-xs text-muted-foreground has-checked:font-bold has-checked:text-primary"
          >
            <input
              type="radio"
              name={id}
              checked={i === selected}
              onChange={() => select(i)}
              aria-label={`${label}, ${value === null ? "Tidak ada data" : text}`}
              className="absolute -top-9 bottom-0 w-full cursor-pointer appearance-none rounded-md focus-visible:outline-2 focus-visible:outline-ring"
            />
            <span aria-hidden="true">{label.slice(0, 3)}</span>
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 top-0 h-(--plot)"
            >
              <span
                className="absolute inset-x-0 text-center tabular-nums"
                style={{ top: `${y}%` }}
              >
                <span className="absolute left-1/2 -top-8 -translate-x-1/2 rounded bg-card px-0.5">
                  {text}
                </span>
                {value !== null && i !== selected && (
                  <span className="absolute left-1/2 size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-primary bg-card" />
                )}
              </span>
            </span>
          </label>
        ))}
        {current.value !== null && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute top-0 h-(--plot) motion-safe:transition-[left] motion-safe:duration-[170ms] motion-safe:ease-out"
            style={{ left: `${current.x}%` }}
          >
            <span
              className="absolute bottom-0 w-px bg-primary/35 motion-safe:transition-[top] motion-safe:duration-[170ms] motion-safe:ease-out"
              style={{ top: `${current.y}%` }}
            >
              <span className="absolute top-0">
                <FocusPoint />
              </span>
            </span>
          </div>
        )}
      </div>
      <div className="mt-2 flex min-h-10 flex-wrap items-center justify-between gap-x-2 text-sm">
        <span aria-live="polite" className="text-muted-foreground">
          {current.label}{" "}
          <strong className="ml-1 text-foreground tabular-nums">
            {current.value === null ? "Tidak ada data" : current.text}
          </strong>
        </span>
        {current.month !== reportMonth && (
          <button
            type="button"
            className="control-focus inline-flex min-h-10 items-center gap-2 rounded-md font-medium text-link hover:underline"
            onClick={() => onMonthChange(current.month)}
          >
            Buka laporan<span className="sr-only"> {current.label}</span>
            <ArrowRight aria-hidden className="size-4" />
          </button>
        )}
      </div>
    </>
  );
}
