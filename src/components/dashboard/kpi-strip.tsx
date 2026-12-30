import { DataPopover } from "@/components/charts/data-popup";
import { Popover, PopoverTrigger } from "@/components/ui/popover";
import "./data-motion.css";
import { todayJakarta } from "@shared/dates";
import { Link } from "@tanstack/react-router";
import { ArrowUpRight, TrendingDown, TrendingUp } from "lucide-react";
import type { ReactNode } from "react";
import { FocusPoint } from "@/components/focus-point";
import { InfoHint } from "@/components/info-hint";
import { Disclosure } from "@/components/ui/disclosure";
import {
  type Comparison,
  isFutureQuarter,
  type Quarter,
} from "@/lib/dashboard-views";
import { cn } from "@/lib/utils";
import { SummaryPanel } from "./summary-panel";

export type DashboardLink = {
  to: "/funnel" | "/hoshin" | "/activities" | "/certifications";
  search?: Record<string, string>;
};

export type Kpi = {
  label: string;
  value: string;
  /** Penjelas angka, misalnya "12 deal" atau "US$2 jt dari US$5 jt". */
  detail?: string;
  info?: string;
  onActivate?: () => void;
  breakdown?: ReactNode;
  comparison?: Comparison | null;
  link?: DashboardLink;
};

export function MetricLink({
  link,
  label,
}: {
  link: DashboardLink;
  label: string;
}) {
  return (
    <Link
      to={link.to}
      search={link.search ?? {}}
      aria-label={label}
      title={label}
      className="control-focus inline-flex size-8 shrink-0 items-center justify-center rounded-lg text-link hover:bg-control-hover"
    >
      <ArrowUpRight aria-hidden className="size-4" />
    </Link>
  );
}
export function MetricHeading({
  label,
  info,
}: {
  label: string;
  info: string;
}) {
  return (
    <div className="flex items-center gap-1 px-1.5 text-sm text-deck-muted">
      {label}
      <InfoHint label={`Cara menghitung ${label}`}>{info}</InfoHint>
    </div>
  );
}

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
        {(kpi.onActivate || kpi.link) && (
          <ArrowUpRight
            aria-hidden="true"
            className="size-4 shrink-0 text-primary"
          />
        )}
      </span>
      <span
        key={kpi.value}
        className={cn(
          "metric-value font-semibold tabular-nums tracking-tight [overflow-wrap:anywhere]",
          primary
            ? "text-[clamp(2rem,11.4cqi,3rem)]"
            : "text-xl @min-[330px]/dashboard:text-[22px] @xl/dashboard:text-[26px]",
        )}
      >
        {kpi.value}
      </span>
      {kpi.detail ? (
        <span
          className={cn(
            "text-deck-muted tabular-nums",
            primary ? "text-sm font-medium" : "text-xs",
          )}
        >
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
  progress,
  scale,
  children,
}: {
  scope?: Quarter;
  /** Nama region untuk pembaca layar. */
  label: string;
  caption?: ReactNode;
  items: readonly Kpi[];
  progress?: number | null;
  scale?: ReactNode;
  children: ReactNode;
}) {
  const compared =
    scope !== undefined && !isFutureQuarter(scope, todayJakarta());
  const [main, ...metrics] = items;
  const width =
    progress == null ? null : `${Math.min(1, Math.max(0, progress)) * 100}%`;
  if (!main) return null;

  function metric(kpi: Kpi, primary = false) {
    const body = <KpiBody kpi={kpi} primary={primary} compared={compared} />;
    const cell = cn(
      "flex min-w-0 flex-col gap-1 rounded-lg p-1.5 text-left",
      primary && "gap-2",
    );
    if (kpi.onActivate)
      return (
        <button
          type="button"
          className={cn(cell, "radar-action-row w-full")}
          onClick={kpi.onActivate}
        >
          {body}
        </button>
      );
    if (kpi.breakdown)
      return (
        <div className="flex min-w-0 items-start">
          <Popover>
            <PopoverTrigger className={cn(cell, "radar-action-row w-full")}>
              {body}
            </PopoverTrigger>
            <DataPopover aria-label={kpi.label}>
              <strong>{kpi.label}</strong>
              {kpi.breakdown}
            </DataPopover>
          </Popover>
          {kpi.link && (
            <MetricLink
              link={kpi.link}
              label={`Buka Funnel untuk ${kpi.label}`}
            />
          )}
        </div>
      );
    if (kpi.info && kpi.link)
      return (
        <div>
          <MetricHeading label={kpi.label} info={kpi.info} />
          <Link
            to={kpi.link.to}
            search={kpi.link.search ?? {}}
            className="flex min-h-11 items-center gap-1 rounded-lg px-1.5 hover:bg-deck-tint focus-visible:ring-2"
          >
            <span className="sr-only">{kpi.label} </span>
            <span
              key={kpi.value}
              className="metric-value min-w-0 text-xl font-semibold tabular-nums tracking-tight [overflow-wrap:anywhere] @min-[330px]/dashboard:text-[22px] @xl/dashboard:text-[26px]"
            >
              {kpi.value}
            </span>
            <ArrowUpRight
              aria-hidden
              className="size-4 shrink-0 text-primary"
            />
          </Link>
        </div>
      );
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
    <SummaryPanel
      label={label}
      chart={<div className="flex min-w-0 flex-col gap-3">{children}</div>}
    >
      <div className="flex flex-col gap-4">
        <div>
          {metric(main, true)}
          {scale}
          {width !== null && (
            <div
              aria-hidden="true"
              className="relative mx-2 my-3 h-2 rounded-full bg-activity/15"
            >
              <div
                className="data-bar h-full rounded-full bg-activity"
                style={{ width }}
              />
              <div
                className="data-marker absolute top-1/2"
                style={{ left: width }}
              >
                <FocusPoint />
              </div>
            </div>
          )}
        </div>
        {metrics.length > 0 && (
          <div
            className={cn("grid gap-2", metrics.length > 1 && "grid-cols-2")}
          >
            {metrics.slice(0, 2).map((kpi) => (
              <div key={kpi.label} className="min-w-0">
                {metric(kpi)}
              </div>
            ))}
          </div>
        )}
        {caption && (
          <div className="px-1.5 text-sm font-medium text-deck-muted">
            {caption}
          </div>
        )}
        {metrics.length > 2 && (
          <Disclosure label="Metrik lainnya" className="mx-1.5">
            <div className="grid grid-cols-2 gap-2">
              {metrics.slice(2).map((kpi) => (
                <div key={kpi.label} className="min-w-0">
                  {metric(kpi)}
                </div>
              ))}
            </div>
          </Disclosure>
        )}
      </div>
    </SummaryPanel>
  );
}
