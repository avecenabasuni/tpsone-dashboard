import { todayJakarta } from "@shared/dates";
import { FUNNEL_STATUS_LABELS } from "@shared/funnel-status";
import type { DealCurrency } from "@shared/schemas/project";
import type {
  CommercialReport,
  InsightsResponse,
  TechnicalReport,
} from "@shared/types";
import { Link } from "@tanstack/react-router";
import { ArrowUpRight } from "lucide-react";
import { useState } from "react";
import { pickMoney } from "@/components/charts/currency-toggle";
import { ProductLogo } from "@/components/product-logo";
import { DisclosureChevron } from "@/components/ui/disclosure";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { REPORT_LABELS, SALES_LABELS } from "@/lib/dashboard-labels";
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
import { projectionInfo, quarterAmounts } from "./brand-targets";
import { periodCaption, pipelineKpi } from "./commercial-dashboard";
import { SalesChart } from "./executive-charts";
import {
  ComparisonText,
  type DashboardLink,
  type Kpi,
  MetricHeading,
  MetricLink,
} from "./kpi-strip";
import { SummaryPanel } from "./summary-panel";
import { TargetScale } from "./target-scale";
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
      label: SALES_LABELS.achievement,
      value: progress === null ? money(won) : percentText(progress),
      detail: target
        ? `${money(won)} dari ${money(target)}`
        : "Target kuartal belum ditetapkan.",
    },
    {
      key: "projection",
      label: SALES_LABELS.forecast,
      value: target
        ? percentText(ratio(projection, target))
        : money(projection),
      detail: money(projection),
    },
    {
      key: "forecast",
      label: SALES_LABELS.potential,
      value: target ? percentText(ratio(forecast, target)) : money(forecast),
      detail: money(forecast),
    },
    target
      ? {
          key: "gap",
          label:
            gap > 0
              ? SALES_LABELS.surplus
              : gap < 0
                ? SALES_LABELS.shortfall
                : SALES_LABELS.onTarget,
          value: money(Math.abs(gap)),
          detail:
            commit || inFunnel
              ? "Jika semua deal Commit dan In Funnel dimenangkan"
              : "Berdasarkan Close Won saja",
        }
      : {
          ...pipelineKpi({ data, currency, scope }),
          key: "open",
        },
    { ...winRateKpi({ data: technical, scope }), key: "rate" },
    { ...pocSuccessKpi(technical, scope), key: "poc" },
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
      className="radar-action-row -mx-2 flex flex-wrap items-center gap-x-3 gap-y-1 px-2 py-1.5"
    >
      <span className="flex min-w-0 items-center gap-1.5 text-link">
        {label}
        <ArrowUpRight aria-hidden className="size-3.5 shrink-0" />
      </span>
      <span className="ml-auto font-medium tabular-nums">{value}</span>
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
    const destination: DashboardLink =
      link ??
      (key === "won"
        ? {
            to: "/funnel",
            search: dealSearch(scope, {
              funnel_status: "won",
              closed_quarter: period,
            }),
          }
        : {
            to: "/hoshin",
            search: { year: String(scope.year), currency, source: "won" },
          });
    const direct = (
      <MetricLink
        link={destination}
        label={
          destination.to === "/hoshin"
            ? `Buka Hoshin Plan untuk ${label}`
            : key === "won"
              ? `Buka Close Won di Funnel untuk ${label}`
              : `Buka Funnel untuk ${label}`
        }
      />
    );
    const style =
      "flex min-w-0 flex-col gap-1 rounded-lg p-1.5 text-left outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50";
    if (key === "projection" || key === "forecast")
      return (
        <div key={key} className="min-w-0">
          <div className="flex items-center justify-between">
            <MetricHeading label={label} info={projectionInfo[key]} />
            {direct}
          </div>
          <button
            type="button"
            aria-haspopup="dialog"
            onClick={() => setActive(key)}
            className={cn(
              style,
              "min-h-11 w-full justify-center py-0 hover:bg-deck-tint",
            )}
          >
            <span className="sr-only">{label} </span>
            <span
              key={detail}
              className="metric-value text-xl font-semibold tabular-nums leading-tight tracking-tight [overflow-wrap:anywhere] @min-[330px]/dashboard:text-[22px] @xl/dashboard:text-[26px]"
            >
              {detail}
            </span>
            {target ? <span className="sr-only">{value}</span> : null}
          </button>
        </div>
      );
    const body =
      key === "won" ? (
        <>
          <span className="flex w-full items-center justify-between text-lg font-semibold">
            {label}
            <DisclosureChevron />
          </span>
          <span className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <span
              key={money(won)}
              className="metric-value text-[clamp(2rem,11.4cqi,3rem)] font-semibold tabular-nums tracking-tight [overflow-wrap:anywhere]"
            >
              {money(won)}
            </span>
            {progress !== null && (
              <span
                key={value}
                data-achieved={progress >= 1}
                className="metric-value rounded-lg bg-activity/8 px-3 py-1 text-sm font-semibold text-activity data-[achieved=true]:bg-positive/10 data-[achieved=true]:text-positive"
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
            ) : (
              <DisclosureChevron />
            )}
          </span>
          <span
            key={value}
            className={cn(
              "metric-value font-semibold tabular-nums leading-tight tracking-tight [overflow-wrap:anywhere]",
              key === "rate" || key === "poc"
                ? "text-2xl"
                : "text-xl @min-[330px]/dashboard:text-[22px] @xl/dashboard:text-[26px]",
            )}
          >
            {value}
          </span>

          <span
            className={cn(
              "text-xs text-deck-muted [overflow-wrap:anywhere]",
              (key === "poc" || key === "rate") && "hidden @xl/dashboard:block",
            )}
          >
            {detail}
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
      <div key={key} className="flex min-w-0 items-start">
        <button
          type="button"
          className={cn(
            style,
            key === "won" && "justify-center gap-2",
            "group/disclosure flex-1 hover:bg-deck-tint",
          )}
          aria-haspopup="dialog"
          onClick={() => setActive(key)}
        >
          {body}
        </button>
        {direct}
      </div>
    );
  };
  return (
    <>
      <SummaryPanel
        label="Angka Utama Perusahaan"
        chart={<SalesChart targets={targets} currency={currency} />}
      >
        {renderMetric(items[0])}
        <div className="mt-6 grid grid-cols-[.95fr_1.05fr] gap-x-2 @min-[900px]/dashboard:mt-8">
          {items.slice(1, 3).map(renderMetric)}
        </div>
      </SummaryPanel>
      <Sheet
        open={!!current}
        onOpenChange={(open) => {
          if (!open) setActive(null);
        }}
      >
        <SheetContent className="w-full gap-0 overflow-y-auto sm:max-w-md">
          <SheetHeader className="panel-cover">
            <SheetTitle>Rincian {current?.label}</SheetTitle>
            <SheetDescription>
              <span className="block">{quarterLabel(scope)}</span>
              {periodCaption(scope, data.usd_idr_rate)}
            </SheetDescription>
            {current && (
              <p className="mt-3 text-2xl sm:text-3xl font-semibold tracking-tight tabular-nums [overflow-wrap:anywhere]">
                {active === "won"
                  ? money(won)
                  : active === "projection"
                    ? money(projection)
                    : active === "forecast"
                      ? money(forecast)
                      : current.value}
              </p>
            )}
          </SheetHeader>
          <div className="space-y-1 p-4 sm:pb-6 text-sm [overflow-wrap:anywhere] sm:px-6">
            {current && (
              <>
                {active === "won" && (
                  <>
                    {deal("won", REPORT_LABELS.close_won, money(won))}
                    <Link
                      to="/hoshin"
                      search={{ year: scope.year, source: "won", currency }}
                      className="radar-action-row -mx-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-2 py-1.5 text-link tabular-nums"
                    >
                      <span>
                        Target {quarterLabel(scope)} di Hoshin Plan{" "}
                        <ArrowUpRight aria-hidden className="inline size-3.5" />
                      </span>
                      <span>{target ? money(target) : "Belum ditetapkan"}</span>
                    </Link>
                    {target > 0 && (
                      <p>
                        {won === target
                          ? "Target tercapai."
                          : won > target
                            ? `Realisasi melebihi target sebesar ${money(won - target)}.`
                            : `Masih perlu ${money(target - won)} untuk mencapai target.`}
                      </p>
                    )}
                  </>
                )}
                {active === "projection" && (
                  <>
                    <p className="mb-3 text-muted-foreground leading-relaxed">
                      {projectionInfo.projection}
                    </p>
                    {deal("won", REPORT_LABELS.close_won, money(won))}
                    {deal("commit", FUNNEL_STATUS_LABELS.commit, money(commit))}
                  </>
                )}
                {active === "forecast" && (
                  <>
                    <p className="mb-3 text-muted-foreground leading-relaxed">
                      {projectionInfo.forecast}
                    </p>
                    {deal("won", REPORT_LABELS.close_won, money(won))}
                    {deal("commit", FUNNEL_STATUS_LABELS.commit, money(commit))}
                    {deal(
                      "in_funnel",
                      FUNNEL_STATUS_LABELS.in_funnel,
                      money(inFunnel),
                    )}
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
                    {deal(
                      "won",
                      REPORT_LABELS.close_won,
                      String(technical.kpi.won),
                    )}
                    {deal(
                      "lost",
                      REPORT_LABELS.close_lost,
                      String(technical.kpi.lost),
                    )}
                  </>
                )}
                {active === "gap" && (
                  <>
                    <p className="mb-3 text-muted-foreground leading-relaxed">
                      Total potensi {money(forecast)} dikurangi target{" "}
                      {money(target)}. Nilai deal dengan beberapa produk dibagi
                      per brand.
                    </p>
                    <ul className="mt-2 space-y-1">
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
                          <li key={row.name}>
                            <Link
                              to="/hoshin"
                              search={{
                                year: scope.year,
                                currency,
                                brand: row.name,
                                source: "won",
                                plan: "product",
                              }}
                              className="radar-action-row -mx-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 p-2"
                            >
                              <span className="break-words">
                                <ProductLogo name={row.name} />
                                {row.name}
                              </span>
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
                            </Link>
                          </li>
                        ))}
                    </ul>
                  </>
                )}
                <div className="mt-4 grid gap-4">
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
    </>
  );
}
