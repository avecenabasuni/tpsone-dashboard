// Target brand kuartal terpilih: Close Won RADAR dan forecast terhadap target
// perusahaan. Dipakai dashboard Manager PS dan eksekutif.
import type { DealCurrency } from "@shared/schemas/project";
import type { InsightsResponse } from "@shared/types";
import { Link } from "@tanstack/react-router";
import { BarList } from "@/components/charts/bar-list";
import { pickMoney } from "@/components/charts/currency-toggle";
import {
  brandProgress,
  brandResults,
  type DashboardScope,
  percentText,
  quarterLabel,
  ratio,
} from "@/lib/dashboard-views";
import { formatCompactMoney } from "@/lib/insights";
import { CARD_LINK, DashboardCard } from "./dashboard-card";
import type { Kpi } from "./kpi-strip";

const VISIBLE = 8;

type Props = {
  targets: InsightsResponse;
  scope: DashboardScope;
  currency: DealCurrency;
};

function HoshinLink({ year, children }: { year: number; children: string }) {
  return (
    <Link to="/hoshin" search={{ year }} className={CARD_LINK}>
      {children}
    </Link>
  );
}

const noTarget = (year: number) =>
  `Belum ada target ${year}. Isi di Hoshin Plan.`;

/** Pencapaian, forecast, dan sisa ke target kuartal ini. */
export function targetKpis(
  targets: InsightsResponse,
  scope: DashboardScope,
  currency: DealCurrency,
): Kpi[] {
  const current = targets.quarters[scope.quarter - 1];
  const link = {
    to: "/hoshin" as const,
    search: { year: String(scope.year), source: "won" },
  };
  if (!current) return [];
  const target = pickMoney(current.target, currency);
  const won = pickMoney(current.won, currency);
  const forecast =
    won +
    pickMoney(current.commit, currency) +
    pickMoney(current.in_funnel, currency);
  const show = (value: number) => formatCompactMoney(value, currency);
  if (target === 0) {
    return [
      {
        label: `Pencapaian ${quarterLabel(scope)}`,
        value: "–",
        detail: noTarget(scope.year),
        link,
      },
      {
        label: "Forecast",
        value: show(forecast),
        detail: "Close Won + Commit + In funnel",
      },
    ];
  }
  const gap = target - forecast;
  return [
    {
      label: `Pencapaian ${quarterLabel(scope)}`,
      value: percentText(ratio(won, target)),
      detail: `${show(won)} dari target ${show(target)}`,
      link,
    },
    {
      label: "Forecast",
      value: percentText(ratio(forecast, target)),
      detail: `${show(forecast)}: Close Won + Commit + In funnel`,
      link,
    },
    {
      label: gap > 0 ? "Belum tertutup" : "Di atas target",
      value: show(Math.abs(gap)),
      detail:
        gap > 0 ? "Sisa target setelah forecast" : "Forecast melebihi target",
      link,
    },
  ];
}

export function hasTargets(targets: InsightsResponse): boolean {
  return targets.quarters.some(
    ({ target }) => target.idr > 0 || target.usd > 0,
  );
}

export function BrandTargetCard({ targets, scope, currency }: Props) {
  const brands = brandProgress(targets.products, currency);
  if (!hasTargets(targets)) {
    const rows = brandResults(targets.products, currency);
    return (
      <DashboardCard
        title={`Close Won dan forecast per brand ${quarterLabel(scope)}`}
        subtitle="Batang penuh = Close Won, batang pudar = forecast"
        empty={rows.length === 0 && noTarget(scope.year)}
        footer={
          <p className="text-muted-foreground">
            Target {scope.year} belum ada.{" "}
            <HoshinLink year={scope.year}>Isi di Hoshin Plan</HoshinLink>
          </p>
        }
      >
        <BarList
          label="Close Won dan forecast per brand"
          items={rows.slice(0, VISIBLE).map((brand) => ({
            key: brand.name,
            label: brand.name,
            value: brand.won,
            forecast: brand.forecast,
            text: formatCompactMoney(brand.won + brand.forecast, currency),
          }))}
        />
      </DashboardCard>
    );
  }
  return (
    <DashboardCard
      title={`Brand terhadap target ${quarterLabel(scope)}`}
      subtitle="Garis tegak = target, batang pudar = forecast"
      empty={brands.length === 0 && noTarget(scope.year)}
      footer={
        <div className="flex flex-col items-start gap-2">
          <p className="text-muted-foreground text-xs">
            Target berlaku untuk seluruh perusahaan. Close Won diambil dari deal
            RADAR per kuartal kalender, jadi bisa berbeda dari Laporan DQ di
            Hoshin Plan.
          </p>
          <HoshinLink year={scope.year}>
            {brands.length > VISIBLE
              ? `Lihat semua ${brands.length} brand di Hoshin Plan`
              : "Buka Hoshin Plan"}
          </HoshinLink>
        </div>
      }
    >
      <BarList
        label="Pencapaian brand terhadap target"
        items={brands.slice(0, VISIBLE).map((brand) => ({
          key: brand.name,
          label: brand.name,
          note: percentText(ratio(brand.won, brand.target)),
          value: brand.won,
          forecast: brand.forecast,
          target: brand.target,
          text: `${formatCompactMoney(brand.won, currency)} / ${formatCompactMoney(brand.target, currency)}`,
        }))}
      />
    </DashboardCard>
  );
}

export function BrandGapCard({ targets, scope, currency }: Props) {
  const brands = brandProgress(targets.products, currency)
    .filter((brand) => brand.gap > 0)
    .sort((a, b) => b.gap - a.gap);
  return (
    <DashboardCard
      title="Gap terbesar"
      subtitle="Sisa target setelah Close Won dan forecast"
      empty={
        brands.length === 0 &&
        (targets.products.some((p) => pickMoney(p.target, currency) > 0)
          ? "Semua target brand tertutup forecast."
          : noTarget(scope.year))
      }
    >
      <BarList
        label="Sisa target per brand"
        items={brands.slice(0, VISIBLE).map((brand) => ({
          key: brand.name,
          label: brand.name,
          note: `forecast ${percentText(ratio(brand.won + brand.forecast, brand.target))}`,
          value: brand.gap,
          text: formatCompactMoney(brand.gap, currency),
        }))}
      />
    </DashboardCard>
  );
}
