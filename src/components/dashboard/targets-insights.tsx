// Bagian "Target & forecast" di dashboard per role. Kuartal mengikuti bulan
// yang dipilih di dashboard (ALL = kuartal berjalan). Data:
// GET /api/reports/insights (project yang terlihat oleh user) + target produk
// seluruh perusahaan.
import { todayJakarta } from "@shared/dates";
import { formatNumber } from "@shared/format";
import type { InsightsResponse } from "@shared/types";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { QueryError } from "@/components/query-error";
import { ReportCardHeader } from "@/components/report-card-header";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import type { DashboardRole } from "@/lib/dashboard-insights";
import { insightsQueryOptions, quarterOfMonth } from "@/lib/insights";
import {
  DealMix,
  Leaderboard,
  PipelineLadder,
  ProductTargets,
} from "./insight-panels";
import { QuarterForecast } from "./quarter-forecast";
import { TargetGauge } from "./target-gauge";

type Currency = "IDR" | "USD";

/** IDR bila ada angkanya; USD bila hanya USD yang terisi. */
function defaultCurrency(insights: InsightsResponse): Currency {
  const sum = (key: "idr" | "usd") =>
    insights.quarters.reduce(
      (total, q) =>
        total + q.won[key] + q.commit[key] + q.in_funnel[key] + q.target[key],
      0,
    );
  return sum("idr") === 0 && sum("usd") > 0 ? "USD" : "IDR";
}

function CurrencyToggle({
  value,
  onChange,
}: {
  value: Currency;
  onChange: (value: Currency) => void;
}) {
  return (
    <ToggleGroup
      type="single"
      variant="outline"
      size="sm"
      value={value}
      onValueChange={(next) => {
        if (next === "IDR" || next === "USD") onChange(next);
      }}
      aria-label="Mata uang"
    >
      <ToggleGroupItem value="IDR">Rp</ToggleGroupItem>
      <ToggleGroupItem value="USD">US$</ToggleGroupItem>
    </ToggleGroup>
  );
}

export function TargetsInsights({
  month,
  view,
}: {
  month: string;
  /** Susunan dashboard (role), bukan atribut ARIA. */
  view: DashboardRole;
}) {
  const { year, quarter } = quarterOfMonth(month, todayJakarta());
  const query = useQuery(insightsQueryOptions(year, quarter));
  const [chosen, setChosen] = useState<Currency | null>(null);
  const fy = String(year % 100).padStart(2, "0");
  const period = `Q${quarter}-FY${fy}`;

  if (query.isPending) {
    return (
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)]">
        <Skeleton className="h-80 rounded-3xl" />
        <Skeleton className="h-80 rounded-3xl" />
      </div>
    );
  }
  if (query.isError) {
    return (
      <QueryError error={query.error} onRetry={() => void query.refetch()} />
    );
  }
  const insights = query.data;
  const rateNote = insights.usd_idr_rate
    ? ` (kurs Rp${formatNumber(insights.usd_idr_rate)})`
    : "";
  const currency = chosen ?? defaultCurrency(insights);
  const current = insights.quarters[quarter - 1];
  const pick = (pair: { idr: number; usd: number }) =>
    currency === "IDR" ? pair.idr : pair.usd;
  const toggle = <CurrencyToggle value={currency} onChange={setChosen} />;
  const showCompanyTarget = view === "executive" || view === "manager";

  return (
    <section
      aria-label={`Target dan forecast ${period}`}
      className="flex flex-col gap-6"
    >
      {showCompanyTarget ? (
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)]">
          <Card className="motion-enter min-w-0">
            <ReportCardHeader
              title={`Pencapaian ${period}`}
              subtitle={`Close Won terhadap target produk seluruh perusahaan${rateNote}`}
              actions={toggle}
            />
            <CardContent>
              <TargetGauge
                label={`Pencapaian ${period}`}
                won={current ? pick(current.won) : 0}
                forecast={
                  current ? pick(current.commit) + pick(current.in_funnel) : 0
                }
                target={current ? pick(current.target) : 0}
                currency={currency}
              />
            </CardContent>
          </Card>
          <Card className="motion-enter min-w-0 [--enter-delay:80ms]">
            <ReportCardHeader
              title={`Forecast FY${fy}`}
              subtitle="Per kuartal: Close Won dan deal open menurut target close"
            />
            <CardContent>
              <QuarterForecast insights={insights} currency={currency} />
            </CardContent>
          </Card>
        </div>
      ) : null}

      <div className="grid items-start gap-6 lg:grid-cols-2">
        <Card className="motion-enter min-w-0 [--enter-delay:120ms]">
          <ReportCardHeader
            title="Pipeline per status"
            subtitle="Deal open, dari Above funnel sampai Commit"
            actions={showCompanyTarget ? undefined : toggle}
          />
          <CardContent>
            <PipelineLadder funnel={insights.funnel} currency={currency} />
          </CardContent>
        </Card>
        {view === "staff" ? (
          <Card className="motion-enter min-w-0 [--enter-delay:160ms]">
            <ReportCardHeader
              title="Jenis deal dan distributor"
              subtitle="Deal open Anda"
            />
            <CardContent>
              <DealMix
                mix={insights.deal_mix}
                distributors={insights.distributors}
                currency={currency}
              />
            </CardContent>
          </Card>
        ) : (
          <Card className="motion-enter min-w-0 [--enter-delay:160ms]">
            <ReportCardHeader
              title={`Leaderboard ${period}`}
              subtitle="Close Won per pemilik deal"
            />
            <CardContent>
              <Leaderboard rows={insights.leaderboard} currency={currency} />
            </CardContent>
          </Card>
        )}
      </div>

      {showCompanyTarget ? (
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
          <Card className="motion-enter min-w-0 [--enter-delay:200ms]">
            <ReportCardHeader
              title={`Target per produk ${period}`}
              subtitle="Garis tegak = target; batang pudar = forecast"
            />
            <CardContent>
              <ProductTargets
                products={insights.products}
                currency={currency}
              />
            </CardContent>
          </Card>
          <Card className="motion-enter min-w-0 [--enter-delay:240ms]">
            <ReportCardHeader
              title="Jenis deal dan distributor"
              subtitle="Deal open"
            />
            <CardContent>
              <DealMix
                mix={insights.deal_mix}
                distributors={insights.distributors}
                currency={currency}
              />
            </CardContent>
          </Card>
        </div>
      ) : null}
    </section>
  );
}
