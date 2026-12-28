// Baris angka utama dashboard: 4 sampai 5 KPI, masing-masing dengan pembanding
// dan tautan ke daftar deal di baliknya.
import { todayJakarta } from "@shared/dates";
import { Link } from "@tanstack/react-router";
import { ArrowUpRight, TrendingDown, TrendingUp } from "lucide-react";

import {
  type Comparison,
  isFutureQuarter,
  type Quarter,
} from "@/lib/dashboard-views";
import { cn } from "@/lib/utils";
import { Deck } from "./deck";

export type DashboardLink = {
  to: "/funnel" | "/hoshin" | "/activities" | "/certifications";
  search?: Record<string, string>;
};

export type Kpi = {
  label: string;
  value: string;
  /** Penjelas angka, misalnya "12 deal" atau "US$2 jt dari US$5 jt". */
  detail?: string;
  comparison?: Comparison | null;
  link?: DashboardLink;
};

export function ComparisonText({ comparison }: { comparison: Comparison }) {
  const Icon = comparison.direction === "down" ? TrendingDown : TrendingUp;
  return (
    <span
      className={cn(
        "flex items-start gap-1 text-xs",
        comparison.tone === "good" && "text-positive",
        comparison.tone === "bad" && "text-negative",
        comparison.tone === "neutral" && "text-deck-muted",
      )}
    >
      {comparison.direction === "same" ? null : (
        <Icon className="mt-0.5 size-3 shrink-0" aria-hidden="true" />
      )}
      {comparison.text}
    </span>
  );
}

function KpiBody({
  kpi,
  compared,
  primary,
}: {
  kpi: Kpi;
  compared: boolean;
  primary: boolean;
}) {
  return (
    <>
      <span
        className={cn(
          "flex w-full items-center justify-between gap-2",
          primary ? "text-lg font-semibold" : "text-sm text-deck-muted",
        )}
      >
        {kpi.label}
        {kpi.link && (
          <ArrowUpRight
            aria-hidden="true"
            className="size-4 shrink-0 text-primary"
          />
        )}
      </span>
      <span
        className={cn(
          "font-semibold tabular-nums tracking-tight [overflow-wrap:anywhere]",
          primary
            ? "text-[clamp(2rem,5cqi,3rem)]"
            : "text-2xl @xl/dashboard:text-[28px]",
        )}
      >
        {kpi.value}
      </span>
      {kpi.detail ? (
        <span className="text-deck-muted text-xs tabular-nums">
          {kpi.detail}
        </span>
      ) : null}
      {compared && kpi.comparison ? (
        <ComparisonText comparison={kpi.comparison} />
      ) : null}
    </>
  );
}

export function KpiStrip({
  scope,
  label,
  caption,
  items,
}: {
  scope: Quarter;
  /** Nama region untuk pembaca layar. */
  label: string;
  caption?: string;
  items: readonly Kpi[];
}) {
  const compared = !isFutureQuarter(scope, todayJakarta());
  const [main, ...metrics] = items;
  if (!main) return null;

  function metric(kpi: Kpi, primary = false) {
    const body = <KpiBody kpi={kpi} primary={primary} compared={compared} />;
    const cell = "flex h-full min-w-0 flex-col justify-center gap-1 rounded-lg";
    return kpi.link ? (
      <Link
        to={kpi.link.to}
        search={kpi.link.search ?? {}}
        className={cn(
          cell,
          "outline-none transition-colors hover:bg-deck-tint focus-visible:ring-[3px] focus-visible:ring-ring/50",
        )}
      >
        {body}
      </Link>
    ) : (
      <div className={cell}>{body}</div>
    );
  }

  return (
    <Deck label={label}>
      <div className="grid min-w-0 gap-5 @min-[900px]/dashboard:grid-cols-[39%_61%] @min-[900px]/dashboard:gap-0">
        <div className="flex min-w-0 flex-col justify-between gap-3 @min-[900px]/dashboard:pr-6">
          {metric(main, true)}
          {caption && <p className="text-sm text-deck-muted">{caption}</p>}
        </div>
        <ul
          className={cn(
            "grid min-w-0 grid-cols-2 gap-x-4 gap-y-5 @min-[900px]/dashboard:px-7",
            metrics.length !== 4 && "@min-[900px]/dashboard:grid-cols-3",
          )}
        >
          {metrics.map((kpi) => (
            <li
              key={kpi.label}
              className={cn(
                "min-w-0",
                metrics.length % 2 === 1 &&
                  "last:col-span-2 @min-[900px]/dashboard:last:col-span-1",
              )}
            >
              {metric(kpi)}
            </li>
          ))}
        </ul>
      </div>
    </Deck>
  );
}
