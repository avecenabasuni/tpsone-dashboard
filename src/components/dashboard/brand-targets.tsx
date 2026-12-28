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

export function quarterAmounts(
  targets: InsightsResponse,
  scope: DashboardScope,
  currency: DealCurrency,
) {
  const current = targets.quarters.find((q) => q.quarter === scope.quarter);
  if (!current) return null;
  const target = pickMoney(current.target, currency);
  const won = pickMoney(current.won, currency);
  const commit = pickMoney(current.commit, currency);
  const inFunnel = pickMoney(current.in_funnel, currency);
  return {
    target,
    won,
    commit,
    inFunnel,
    projection: won + commit,
    forecast: won + commit + inFunnel,
  };
}

/** Pencapaian, forecast, dan sisa ke target kuartal ini. */
export function targetKpis(
  targets: InsightsResponse,
  scope: DashboardScope,
  currency: DealCurrency,
): Kpi[] {
  const current = quarterAmounts(targets, scope, currency);
  const link = {
    to: "/hoshin" as const,
    search: { year: String(scope.year), source: "won", currency },
  };
  if (!current) return [];
  const { target, won, projection, forecast } = current;
  const show = (value: number) => formatCompactMoney(value, currency);
  const commitKpi = {
    label: "Proyeksi Commit",
    value: target ? percentText(ratio(projection, target)) : show(projection),
    detail: "Close Won + Commit",
  };
  if (target === 0) {
    return [
      {
        label: "Realisasi Target",
        value: show(won),
        detail: "Target kuartal belum diatur",
        link,
      },
      commitKpi,
      {
        label: "Potensi Maksimum",
        value: show(forecast),
        detail: "Close Won + Commit + In Funnel",
      },
    ];
  }
  const gap = target - forecast;
  return [
    {
      label: "Realisasi Target",
      value: percentText(ratio(won, target)),
      detail: `${show(won)} dari target ${show(target)}`,
      link,
    },
    commitKpi,
    {
      label: "Potensi Maksimum",
      value: percentText(ratio(forecast, target)),
      detail: "Close Won + Commit + In Funnel",
      link,
    },
    {
      label: gap > 0 ? "Sisa Target" : gap === 0 ? "Sesuai Target" : "Surplus",
      value: show(Math.abs(gap)),
      detail:
        gap === 0 ? undefined : "Jika semua Commit dan In Funnel berhasil",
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
        title={`Close Won dan Potensi per Brand ${quarterLabel(scope)}`}
        subtitle="Batang penuh = Close Won, batang pudar = Commit dan In Funnel"
        empty={rows.length === 0 && noTarget(scope.year)}
        footer={
          <p className="text-muted-foreground">
            Target {scope.year} belum ada.{" "}
            <HoshinLink year={scope.year}>Isi di Hoshin Plan</HoshinLink>
          </p>
        }
      >
        <BarList
          label="Close Won dan Potensi per Brand"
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
      title={`Brand terhadap Target ${quarterLabel(scope)}`}
      subtitle="Garis tegak = target, batang pudar = Commit dan In Funnel"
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
        label="Pencapaian Brand terhadap Target"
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
      title="Gap Terbesar"
      subtitle="Sisa target setelah Close Won, Commit, dan In Funnel"
      empty={
        brands.length === 0 &&
        (targets.products.some((p) => pickMoney(p.target, currency) > 0)
          ? "Potensi maksimum mencakup semua target brand."
          : noTarget(scope.year))
      }
    >
      <BarList
        label="Sisa Target per Brand"
        items={brands.slice(0, VISIBLE).map((brand) => ({
          key: brand.name,
          label: brand.name,
          note: `potensi ${percentText(ratio(brand.won + brand.forecast, brand.target))}`,
          value: brand.gap,
          text: formatCompactMoney(brand.gap, currency),
        }))}
      />
    </DashboardCard>
  );
}
