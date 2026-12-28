import { todayJakarta } from "@shared/dates";
import { FUNNEL_STATUS_LABELS } from "@shared/funnel-status";
import type { DealCurrency } from "@shared/schemas/project";
import type {
  CommercialReport,
  InsightsResponse,
  TechnicalReport,
} from "@shared/types";
import { Link } from "@tanstack/react-router";
import { ArrowUpRight, Info } from "lucide-react";
import { useState } from "react";
import { pickMoney } from "@/components/charts/currency-toggle";
import { FocusPoint } from "@/components/focus-point";
import { DisclosureChevron } from "@/components/ui/disclosure";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import {
  type DashboardScope,
  dealSearch,
  isFutureQuarter,
  percentText,
  quarterKey,
  quarterLabel,
  ratio,
} from "@/lib/dashboard-views";
import { formatCompactMoney } from "@/lib/insights";
import { cn } from "@/lib/utils";
import { quarterAmounts } from "./brand-targets";
import { periodCaption, pipelineKpi } from "./commercial-dashboard";
import { SalesChart } from "./executive-charts";
import { ComparisonText, type Kpi } from "./kpi-strip";
import { pocSuccessKpi, winRateKpi } from "./technical-dashboard";

type Props = {
  scope: DashboardScope;
  targets: InsightsResponse;
  currency: DealCurrency;
  data: CommercialReport;
  technical: TechnicalReport;
};
type Metric = Kpi & {
  key: "won" | "projection" | "forecast" | "gap" | "rate" | "poc" | "open";
};

export function ExecutiveSummary({
  scope,
  targets,
  currency,
  data,
  technical,
}: Props) {
  const [active, setActive] = useState<Metric["key"] | null>(null);

  const q = quarterAmounts(targets, scope, currency);
  if (!q)
    return <p role="status">Rincian {quarterLabel(scope)} belum tersedia.</p>;
  const { target, won, commit, inFunnel, projection, forecast } = q;
  const gap = forecast - target;
  const money = (n: number) => formatCompactMoney(n, currency);
  const progress = ratio(won, target);
  const items: [Metric, ...Metric[]] = [
    {
      key: "won",
      label: "Pencapaian Target",
      value: progress === null ? money(won) : percentText(progress),
      detail: target
        ? `${money(won)} dari ${money(target)}`
        : "Target kuartal belum diatur",
    },
    {
      key: "projection",
      label: "Forecast",
      value: target
        ? percentText(ratio(projection, target))
        : money(projection),
      detail: money(projection),
    },
    {
      key: "forecast",
      label: "Potensi Maksimum",
      value: target ? percentText(ratio(forecast, target)) : money(forecast),
      detail: money(forecast),
    },
    target
      ? {
          key: "gap",
          label:
            gap > 0
              ? "Potensi Surplus"
              : gap < 0
                ? "Potensi Kekurangan"
                : "Potensi Sesuai Target",
          value: money(Math.abs(gap)),
          detail:
            commit || inFunnel
              ? "Jika semua Commit dan In Funnel berhasil"
              : "Berdasarkan Close Won saja",
        }
      : {
          ...pipelineKpi({ data, currency, scope }),
          key: "open",
          label: "Pipeline Aktif Saat Ini",
        },
    { ...winRateKpi({ data: technical, scope }), key: "rate" },
    { ...pocSuccessKpi(technical), key: "poc" },
  ];
  const compared = !isFutureQuarter(scope, todayJakarta());
  const current = items.find((item) => item.key === active);
  const period = quarterKey(scope);
  const deal = (
    status: "won" | "lost" | "commit" | "in_funnel",
    label: string,
    value: string,
  ) => (
    <Link
      to="/funnel"
      search={dealSearch(scope, {
        funnel_status: status,
        ...(status === "won" || status === "lost"
          ? { closed_quarter: period }
          : { target_quarter: period, status: "open" }),
      })}
      className="flex min-h-10 items-center justify-between gap-3 py-1 underline decoration-border underline-offset-4 hover:decoration-current"
    >
      {label}
      <span className="font-medium tabular-nums">{value}</span>
    </Link>
  );
  const renderMetric = ({
    key,
    label,
    value,
    detail,
    comparison,
    link,
  }: Metric) => {
    const style =
      "flex min-w-0 flex-col gap-1 rounded-lg p-1.5 text-left outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50";
    const projected = key === "projection" || key === "forecast";
    const body =
      key === "won" ? (
        <>
          <span className="flex w-full items-center justify-between text-lg font-semibold">
            {label}
            <DisclosureChevron />
          </span>
          <span className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <span className="text-[clamp(2rem,11.4cqi,3rem)] font-semibold tabular-nums tracking-tight [overflow-wrap:anywhere]">
              {money(won)}
            </span>
            {progress !== null && (
              <span
                data-achieved={progress >= 1}
                className="rounded-lg bg-activity/8 px-3 py-1 text-sm font-semibold text-activity data-[achieved=true]:bg-positive/10 data-[achieved=true]:text-positive"
              >
                {value}
              </span>
            )}
          </span>
          {progress === null ? (
            <span className="text-sm text-deck-muted">{detail}</span>
          ) : (
            <>
              <span
                className={
                  progress >= 1
                    ? "text-sm text-positive"
                    : "text-sm text-deck-muted"
                }
              >
                {won === target
                  ? "Target tercapai."
                  : won > target
                    ? `Realisasi ${money(won - target)} di atas target.`
                    : "Kurang " +
                      money(target - won) +
                      " untuk mencapai target."}
              </span>
              <TargetScale
                progress={progress}
                target={money(target)}
                zero={money(0)}
              />
            </>
          )}
        </>
      ) : (
        <>
          <span className="flex w-full items-start gap-2 text-sm text-deck-muted max-[374px]:min-h-11">
            {label}
            {key === "open" ? (
              <ArrowUpRight aria-hidden="true" className="size-4 shrink-0" />
            ) : projected ? (
              <Info className="size-5 shrink-0" aria-hidden="true" />
            ) : (
              <DisclosureChevron />
            )}
          </span>
          <span
            className={cn(
              "font-semibold tabular-nums leading-tight tracking-tight [overflow-wrap:anywhere]",
              key === "rate" || key === "poc"
                ? "text-2xl"
                : "text-xl @min-[330px]/dashboard:text-[22px] @xl/dashboard:text-[26px]",
            )}
          >
            {projected ? detail : value}
          </span>

          <span
            className={cn(
              "text-xs text-deck-muted [overflow-wrap:anywhere]",
              projected && "sr-only",
              (key === "poc" || key === "rate") && "hidden @xl/dashboard:block",
            )}
          >
            {projected ? (target ? value : null) : detail}
          </span>
          {compared && comparison && (
            <span className="hidden @xl/dashboard:block">
              <ComparisonText comparison={comparison} />
            </span>
          )}
        </>
      );
    if (key === "open" && link)
      return (
        <Link
          key={key}
          className={cn(
            style,
            "hover:bg-deck-tint underline-offset-4 hover:underline",
          )}
          to={link.to}
          search={link.search}
        >
          {body}
        </Link>
      );
    return (
      <button
        type="button"
        key={key}
        className={cn(
          style,
          key === "won" && "justify-center gap-2",
          "group/disclosure hover:bg-deck-tint",
        )}
        aria-haspopup="dialog"
        onClick={() => setActive(key)}
      >
        {body}
      </button>
    );
  };
  return (
    <section
      aria-label="Angka Utama Perusahaan"
      className="grid gap-4 @min-[900px]/dashboard:grid-cols-[39%_61%] @min-[900px]/dashboard:gap-0 @min-[900px]/dashboard:glass-card"
    >
      <div className="flex min-w-0 flex-col justify-between p-3 @max-[900px]/dashboard:glass-card @min-[900px]/dashboard:p-6">
        {renderMetric(items[0])}
        <div className="mt-6 grid grid-cols-[.95fr_1.05fr] gap-x-2 @min-[900px]/dashboard:mt-8">
          {items.slice(1, 3).map(renderMetric)}
        </div>
      </div>
      <div className="grid min-w-0 p-4 @max-[900px]/dashboard:glass-card @min-[900px]/dashboard:my-6 @min-[900px]/dashboard:px-7 @min-[900px]/dashboard:py-0">
        <SalesChart targets={targets} currency={currency} />
      </div>
      <Sheet
        open={!!current}
        onOpenChange={(open) => {
          if (!open) setActive(null);
        }}
      >
        <SheetContent className="w-full overflow-y-auto sm:max-w-md">
          <SheetHeader>
            <SheetTitle>Rincian {current?.label}</SheetTitle>
            <SheetDescription>
              {quarterLabel(scope)} · {periodCaption(scope, data.usd_idr_rate)}
            </SheetDescription>
          </SheetHeader>
          <div className="px-5 pb-6 text-sm">
            {current && (
              <>
                <p className="mb-4 text-3xl font-semibold tabular-nums">
                  {active === "won"
                    ? money(won)
                    : active === "projection"
                      ? money(projection)
                      : active === "forecast"
                        ? money(forecast)
                        : current.value}
                </p>
                {active === "won" && (
                  <>
                    {deal("won", "Close Won", money(won))}
                    <Link
                      to="/hoshin"
                      search={{ year: scope.year, source: "won", currency }}
                      className="flex min-h-10 items-center justify-between gap-3 underline underline-offset-4"
                    >
                      Target {quarterLabel(scope)} di Hoshin Plan {scope.year}
                      <span>{money(target)}</span>
                    </Link>
                    {target > 0 && (
                      <p>
                        {won > target
                          ? "Realisasi melebihi target "
                          : "Sisa ke target "}
                        {money(Math.abs(target - won))}
                      </p>
                    )}
                  </>
                )}
                {active === "projection" && (
                  <>
                    <p className="text-deck-muted">
                      Forecast mengasumsikan semua deal Commit dengan target
                      close di kuartal ini berhasil.
                    </p>
                    {deal("won", "Close Won", money(won))}
                    {deal("commit", "Commit", money(commit))}
                    <p className="flex justify-between gap-2 font-semibold">
                      Total Forecast <span>{money(projection)}</span>
                    </p>
                  </>
                )}
                {active === "forecast" && (
                  <>
                    <p className="text-deck-muted">
                      Potensi maksimum mengasumsikan semua deal Commit dan In
                      Funnel dengan target close di kuartal ini berhasil.
                    </p>
                    {deal("won", "Close Won", money(won))}
                    {deal("commit", "Commit", money(commit))}
                    {deal(
                      "in_funnel",
                      FUNNEL_STATUS_LABELS.in_funnel,
                      money(inFunnel),
                    )}
                    <p className="flex justify-between gap-2 font-semibold">
                      Total Potensi <span>{money(forecast)}</span>
                    </p>
                  </>
                )}
                {(active === "rate" || active === "poc") &&
                  compared &&
                  current.comparison && (
                    <div className="mb-2">
                      <ComparisonText comparison={current.comparison} />
                    </div>
                  )}
                {active === "poc" && (
                  <p className="flex flex-wrap gap-x-6 py-2 tabular-nums">
                    <span>Berhasil {technical.kpi.poc_success}</span>
                    <span>Gagal {technical.kpi.poc_failed}</span>
                  </p>
                )}
                {active === "rate" && (
                  <>
                    {deal("won", "Close Won", String(technical.kpi.won))}
                    {deal("lost", "Close Lost", String(technical.kpi.lost))}
                  </>
                )}
                {active === "gap" && (
                  <>
                    <p className="text-deck-muted">
                      Total potensi {money(forecast)} dikurangi target{" "}
                      {money(target)}. Deal multi-produk dibagi per brand.
                    </p>
                    <ul className="mt-2 max-h-64 divide-y divide-border/60 overflow-y-auto">
                      {targets.products
                        .map((p) => ({
                          name: p.name,
                          target: pickMoney(p.target, currency),
                          amount:
                            pickMoney(p.won, currency) +
                            pickMoney(p.forecast, currency),
                        }))
                        .filter((row) => row.target || row.amount)
                        .sort(
                          (a, b) => a.amount - a.target - (b.amount - b.target),
                        )
                        .map((row) => (
                          <li
                            key={row.name}
                            className="flex flex-wrap justify-between gap-x-3 py-2"
                          >
                            <span className="break-words">{row.name}</span>
                            <span className="tabular-nums">
                              {!row.target
                                ? "Tanpa target, potensi "
                                : row.amount < row.target
                                  ? "Kurang "
                                  : row.amount > row.target
                                    ? "Lebih "
                                    : "Sesuai target"}
                              {row.amount !== row.target &&
                                money(Math.abs(row.amount - row.target))}
                            </span>
                          </li>
                        ))}
                    </ul>
                  </>
                )}
                <div className="mt-5 grid gap-2 border-t border-border pt-3">
                  {items
                    .slice(3)
                    .filter((item) => item.key !== active)
                    .map(renderMetric)}
                </div>
              </>
            )}
          </div>
        </SheetContent>
      </Sheet>
    </section>
  );
}

function TargetScale({
  progress,
  target,
  zero,
}: {
  progress: number;
  target: string;
  zero: string;
}) {
  const scale = Math.max(1.2, Math.ceil(progress * 5 + 0.5) / 5);
  const end = Math.max(0, progress / scale) * 100;
  return (
    <span className="block w-full px-3 pt-4">
      <span
        aria-hidden="true"
        className="relative block h-1.5 rounded-full bg-activity/15"
      >
        <span className="absolute -top-2 h-1 w-full bg-[repeating-linear-gradient(to_right,currentColor_0_1px,transparent_1px_3.125%)] text-activity/30" />
        <span
          className="absolute inset-y-0 left-0 rounded-full bg-activity"
          style={{ width: `${end}%` }}
        />
        <span
          className="absolute -top-2 h-[22px] w-0.5 bg-current"
          style={{ left: `${100 / scale}%` }}
        />
        <span className="absolute top-1/2" style={{ left: `${end}%` }}>
          <FocusPoint />
        </span>
      </span>
      <span className="mt-3 flex flex-wrap justify-between gap-1 text-xs">
        <span className="text-deck-muted">{zero}</span>
        <span className="font-semibold">Target {target}</span>
      </span>
    </span>
  );
}
