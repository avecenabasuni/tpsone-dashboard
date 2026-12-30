// Target brand kuartal terpilih: Close Won RADAR dan forecast terhadap target
// perusahaan. Dipakai dashboard Manager PS dan eksekutif.
import type { DealCurrency } from "@shared/schemas/project";
import type { InsightsResponse } from "@shared/types";
import { Link } from "@tanstack/react-router";
import type { BarItem } from "@/components/charts/bar-list";
import { BarList } from "@/components/charts/bar-list";
import { pickMoney } from "@/components/charts/currency-toggle";
import { ProductLogo } from "@/components/product-logo";
import { SALES_LABELS } from "@/lib/dashboard-labels";
import {
  brandProgress,
  brandResults,
  type DashboardScope,
  dealSearch,
  percentText,
  quarterKey,
  quarterLabel,
  ratio,
} from "@/lib/dashboard-views";
import { formatCompactMoney } from "@/lib/insights";
import { CARD_LINK, DashboardCard } from "./dashboard-card";
import type { Kpi } from "./kpi-strip";

const VISIBLE = 8;

function brandRow(
  name: string,
  year: number,
  currency: DealCurrency,
): Pick<BarItem, "icon" | "renderRow"> {
  return {
    icon: <ProductLogo name={name} />,
    renderRow: (content, className) => (
      <Link
        to="/hoshin"
        search={{ year, currency, plan: "product", source: "won", brand: name }}
        className={className}
      >
        {content}
      </Link>
    ),
  };
}

export const projectionInfo = {
  projection:
    "Forecast adalah jumlah Close Won dan nilai deal Commit dengan target close pada kuartal terpilih.",
  forecast:
    "Potensi maksimum adalah jumlah forecast dan nilai deal In Funnel dengan target close pada kuartal terpilih.",
};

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

const noTarget = (scope: DashboardScope) =>
  `Belum ada target brand untuk ${quarterLabel(scope)} dalam mata uang ini.`;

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
  if (!current)
    return [
      {
        label: SALES_LABELS.achievement,
        value: "–",
        detail: `Rincian ${quarterLabel(scope)} belum tersedia.`,
        link,
      },
    ];
  const { target, won, projection, forecast } = current;
  const show = (value: number) => formatCompactMoney(value, currency);
  const gap = target - forecast;
  return [
    {
      label: SALES_LABELS.achievement,
      value: show(won),
      detail: target
        ? `${percentText(ratio(won, target))} dari target ${show(target)}`
        : "Target kuartal belum ditetapkan.",
      link: {
        to: "/funnel",
        search: dealSearch(scope, {
          funnel_status: "won",
          closed_quarter: quarterKey(scope),
        }),
      },
    },
    {
      label: SALES_LABELS.forecast,
      value: show(projection),
      info: projectionInfo.projection,
      link,
    },
    {
      label: SALES_LABELS.potential,
      value: show(forecast),
      info: projectionInfo.forecast,
      link,
    },
    ...(target
      ? [
          {
            label:
              gap > 0
                ? SALES_LABELS.shortfall
                : gap === 0
                  ? SALES_LABELS.onTarget
                  : SALES_LABELS.surplus,
            value: show(Math.abs(gap)),
            detail: "Jika semua deal Commit dan In Funnel dimenangkan",
            link,
          },
        ]
      : []),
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
        info="Bagian pekat menunjukkan Close Won. Bagian pudar menunjukkan Commit dan In Funnel."
        empty={
          rows.length === 0 &&
          "Belum ada realisasi atau potensi penjualan pada kuartal ini."
        }
        footer={
          <p className="text-muted-foreground">
            Target tahun {scope.year} belum ditetapkan.{" "}
            <HoshinLink year={scope.year}>Buka Hoshin Plan</HoshinLink>
          </p>
        }
      >
        <BarList
          label="Close Won dan Potensi per Brand"
          items={rows.slice(0, VISIBLE).map((brand) => ({
            ...brandRow(brand.name, scope.year, currency),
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
      title={SALES_LABELS.brand}
      subtitle={quarterLabel(scope)}
      info="Garis menandai target perusahaan. Bagian pudar menunjukkan Commit dan In Funnel. Close Won mengikuti kuartal kalender RADAR sehingga nilainya bisa berbeda dari Laporan DQ."
      empty={brands.length === 0 && noTarget(scope)}
      footer={
        <div className="flex flex-col items-start gap-2">
          <HoshinLink year={scope.year}>
            {brands.length > VISIBLE
              ? `Lihat semua ${brands.length} brand di Hoshin Plan`
              : "Buka Hoshin Plan"}
          </HoshinLink>
        </div>
      }
    >
      <BarList
        compact
        highlight={brands[0]?.name}
        label={SALES_LABELS.brand}
        items={brands.slice(0, VISIBLE).map((brand) => ({
          ...brandRow(brand.name, scope.year, currency),
          key: brand.name,
          label: brand.name,
          note: `${percentText(ratio(brand.won, brand.target))} dari ${formatCompactMoney(brand.target, currency)}`,
          value: brand.won,
          forecast: brand.forecast,
          target: brand.target,
          text: formatCompactMoney(brand.won, currency),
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
      title="Sisa Target Terbesar"
      info="Sisa target setelah Close Won, Commit, dan In Funnel"
      empty={
        brands.length === 0 &&
        (targets.products.some((p) => pickMoney(p.target, currency) > 0)
          ? "Potensi maksimum setiap brand sudah mencapai atau melebihi target."
          : noTarget(scope))
      }
    >
      <BarList
        label="Sisa Target per Brand"
        items={brands.slice(0, VISIBLE).map((brand) => ({
          ...brandRow(brand.name, scope.year, currency),
          key: brand.name,
          label: brand.name,
          note: `potensi ${percentText(ratio(brand.won + brand.forecast, brand.target))} dari target`,
          value: brand.gap,
          text: formatCompactMoney(brand.gap, currency),
        }))}
      />
    </DashboardCard>
  );
}
