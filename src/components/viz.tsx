import type { CSSProperties } from "react";
import { cn } from "@/lib/utils";

/** Id pola bergaris untuk Close Lost / Cert failed di Recharts. */
export const LOST_STRIPE_ID = "viz-lost-stripe";
export const LOST_STRIPE_FILL = `url(#${LOST_STRIPE_ID})`;

/** Latar bergaris untuk bar berbasis div dan swatch legend (Close Lost / Cert failed). */
export const LOST_STRIPE_BACKGROUND =
  "var(--viz-lost) repeating-linear-gradient(135deg, transparent 0 3px, rgb(255 255 255 / .45) 3px 5px)";

/** Pola bergaris di dalam `<defs>` chart Recharts. */
export function LostStripeDefs() {
  return (
    <defs>
      <pattern
        id={LOST_STRIPE_ID}
        patternUnits="userSpaceOnUse"
        width="6"
        height="6"
        patternTransform="rotate(45)"
      >
        <rect width="6" height="6" fill="var(--viz-lost)" />
        <line
          x1="0"
          y1="0"
          x2="0"
          y2="6"
          stroke="white"
          strokeOpacity="0.45"
          strokeWidth="2"
        />
      </pattern>
    </defs>
  );
}

export type LegendItem = { label: string; style: CSSProperties };

/** Legend kustom: swatch 10px rounded dan label. */
export function VizLegend({
  items,
  className,
}: {
  items: LegendItem[];
  className?: string;
}) {
  return (
    <ul
      className={cn(
        "flex flex-wrap items-center gap-x-4 gap-y-1 text-muted-foreground text-xs",
        className,
      )}
    >
      {items.map((item) => (
        <li key={item.label} className="flex items-center gap-1.5">
          <span
            aria-hidden
            className="size-2.5 shrink-0 rounded-sm"
            style={item.style}
          />
          {item.label}
        </li>
      ))}
    </ul>
  );
}
