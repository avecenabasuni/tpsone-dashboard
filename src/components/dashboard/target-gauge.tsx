// Gauge tersegmen: Close Won terhadap target kuartal, dengan forecast (Commit
// + In funnel) sebagai segmen pudar di depannya. Segmen terisi berurutan saat
// muncul (mati bila "kurangi gerakan").
import { useId } from "react";
import { formatCompactMoney } from "@/lib/insights";

const SEGMENTS = 36;
const RADIUS = 86;
const CENTER_X = 100;
const CENTER_Y = 100;

function segmentPath(index: number): string {
  const gap = 0.012;
  const start = Math.PI + (index / SEGMENTS) * Math.PI + gap;
  const end = Math.PI + ((index + 1) / SEGMENTS) * Math.PI - gap;
  const inner = RADIUS - 16;
  const p = (r: number, a: number) =>
    `${(CENTER_X + r * Math.cos(a)).toFixed(2)} ${(CENTER_Y + r * Math.sin(a)).toFixed(2)}`;
  return `M ${p(inner, start)} L ${p(RADIUS, start)} A ${RADIUS} ${RADIUS} 0 0 1 ${p(RADIUS, end)} L ${p(inner, end)} A ${inner} ${inner} 0 0 0 ${p(inner, start)} Z`;
}

export function TargetGauge({
  won,
  forecast,
  target,
  currency,
  label,
}: {
  won: number;
  forecast: number;
  target: number;
  currency: "IDR" | "USD";
  label: string;
}) {
  const id = useId().replace(/:/g, "");
  const wonRatio = target > 0 ? won / target : 0;
  const forecastRatio = target > 0 ? (won + forecast) / target : 0;
  const wonSegments = Math.min(SEGMENTS, Math.round(wonRatio * SEGMENTS));
  const forecastSegments = Math.min(
    SEGMENTS,
    Math.round(forecastRatio * SEGMENTS),
  );
  const percent = Math.round(wonRatio * 100);
  const summary =
    target > 0
      ? `${label}: ${formatCompactMoney(won, currency)} dari target ${formatCompactMoney(target, currency)} (${percent}%). Dengan forecast ${formatCompactMoney(won + forecast, currency)}.`
      : `${label}: belum ada target.`;

  return (
    <figure className="flex flex-col items-center gap-2">
      <svg
        viewBox="0 0 200 112"
        className="w-full max-w-72"
        role="img"
        aria-label={summary}
      >
        <defs>
          <linearGradient id={`g-${id}`} x1="0" x2="1" y1="0" y2="0">
            <stop offset="0%" stopColor="var(--spectrum-1)" />
            <stop offset="50%" stopColor="var(--spectrum-2)" />
            <stop offset="100%" stopColor="var(--spectrum-3)" />
          </linearGradient>
        </defs>
        {Array.from({ length: SEGMENTS }, (_, index) => {
          const filled = index < wonSegments;
          const forecasted = !filled && index < forecastSegments;
          return (
            <path
              // biome-ignore lint/suspicious/noArrayIndexKey: segmen statis, urutannya tetap.
              key={index}
              d={segmentPath(index)}
              fill={filled || forecasted ? `url(#g-${id})` : "var(--muted)"}
              opacity={forecasted ? 0.32 : 1}
              className="gauge-segment"
              style={{ ["--segment-delay" as string]: `${index * 18}ms` }}
            />
          );
        })}
        <text
          x={CENTER_X}
          y={88}
          textAnchor="middle"
          className="fill-foreground font-light text-[30px] tabular-nums"
        >
          {target > 0 ? `${percent}%` : "—"}
        </text>
        <text
          x={CENTER_X}
          y={106}
          textAnchor="middle"
          className="fill-muted-foreground text-[9px]"
        >
          {target > 0 ? "dari target" : "belum ada target"}
        </text>
      </svg>
      <figcaption className="flex flex-col items-center gap-0.5 text-center text-sm">
        <span className="tabular-nums">
          {formatCompactMoney(won, currency)}
          <span className="text-muted-foreground">
            {" "}
            / {formatCompactMoney(target, currency)}
          </span>
        </span>
        <span className="text-muted-foreground text-xs tabular-nums">
          Forecast {formatCompactMoney(won + forecast, currency)} (Close Won +
          Commit + In funnel)
        </span>
      </figcaption>
    </figure>
  );
}
