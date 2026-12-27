// Baris angka utama dashboard: 4 sampai 5 KPI, masing-masing dengan pembanding
// dan tautan ke daftar deal di baliknya.
import { todayJakarta } from "@shared/dates";
import { Link } from "@tanstack/react-router";
import { ArrowUpRight, TrendingDown, TrendingUp } from "lucide-react";
import type { ReactNode } from "react";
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

function ComparisonText({ comparison }: { comparison: Comparison }) {
  const Icon = comparison.direction === "down" ? TrendingDown : TrendingUp;
  return (
    <span
      className={cn(
        "flex items-start gap-1 text-xs",
        comparison.tone === "good" && "text-positive",
        comparison.tone === "bad" && "text-destructive",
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

function KpiBody({ kpi, compared }: { kpi: Kpi; compared: boolean }) {
  return (
    <>
      <span className="flex items-center justify-between gap-2 text-deck-muted text-sm">
        {kpi.label}
        {kpi.link ? (
          <ArrowUpRight
            aria-hidden="true"
            className="size-4 shrink-0 text-primary"
          />
        ) : null}
      </span>
      <span className="font-medium text-2xl tabular-nums [overflow-wrap:anywhere] tracking-tight @xl/dashboard:text-[28px]">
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
  actions,
  items,
}: {
  scope: Quarter;
  /** Nama region untuk pembaca layar. */
  label: string;
  caption?: string;
  actions?: ReactNode;
  items: readonly Kpi[];
}) {
  const compared = !isFutureQuarter(scope, todayJakarta());
  const cell = "flex h-full flex-col gap-1 rounded-lg p-2 @xl/dashboard:p-3";
  return (
    <Deck label={label}>
      {caption || actions ? (
        <div className="mb-1 flex min-h-8 items-center justify-between gap-2 px-2 @xl/dashboard:px-3">
          <p className="min-w-0 text-deck-muted text-xs">{caption}</p>
          {actions}
        </div>
      ) : null}
      <ul
        className={cn(
          "grid grid-cols-2 gap-1 @xl/dashboard:gap-2 @xl/dashboard:grid-cols-3",
          items.length > 4
            ? "@5xl/dashboard:grid-cols-5"
            : "@4xl/dashboard:grid-cols-4",
        )}
      >
        {items.map((kpi) => (
          <li
            key={kpi.label}
            className={cn(
              "min-w-0",
              items.length % 2 !== 0 &&
                "last:col-span-2 @xl/dashboard:last:col-span-1",
            )}
          >
            {kpi.link ? (
              <Link
                to={kpi.link.to}
                search={kpi.link.search ?? {}}
                className={cn(
                  cell,
                  "group outline-none transition-colors hover:bg-deck-tint focus-visible:ring-[3px] focus-visible:ring-ring/50",
                )}
              >
                <KpiBody kpi={kpi} compared={compared} />
              </Link>
            ) : (
              <div className={cell}>
                <KpiBody kpi={kpi} compared={compared} />
              </div>
            )}
          </li>
        ))}
      </ul>
    </Deck>
  );
}
