// Dua grafik di atas daftar Funnel. Angkanya dihitung server dari semua deal
// hasil filter, bukan hanya halaman yang tampil. Klik = filter daftar.
import { formatNumber } from "@shared/format";
import { FUNNEL_STATUS_LABELS, type FunnelStatus } from "@shared/funnel-status";
import type { DealCurrency } from "@shared/schemas/project";
import type { FunnelSummary } from "@shared/types";
import { useQuery } from "@tanstack/react-query";
import { memo, useState } from "react";
import { BarList } from "@/components/charts/bar-list";
import {
  CurrencyToggle,
  defaultCurrency,
  pickMoney,
} from "@/components/charts/currency-toggle";
import { DonutChart } from "@/components/charts/donut-chart";
import { QueryError } from "@/components/query-error";
import { ReportCardHeader } from "@/components/report-card-header";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { formatCompactMoney } from "@/lib/insights";
import { type FunnelFilters, projectSummaryQueryOptions } from "@/lib/projects";

const MAX_PRODUCTS = 8;

const STATUS_COLOR: Record<FunnelStatus, string> = {
  above_funnel: "var(--viz-above)",
  in_funnel: "var(--viz-in)",
  commit: "var(--viz-commit)",
  won: "var(--viz-won)",
  lost: "var(--viz-lost)",
  dropped: "var(--viz-dropped)",
};

function topProducts(summary: FunnelSummary, currency: DealCurrency) {
  return summary.products
    .filter((product) => pickMoney(product.value, currency) > 0)
    .sort(
      (a, b) => pickMoney(b.value, currency) - pickMoney(a.value, currency),
    );
}

export const FunnelCharts = memo(function FunnelCharts({
  filters,
  scope,
  onFilterChange,
}: {
  filters: FunnelFilters;
  scope: string;
  onFilterChange: (patch: Partial<FunnelFilters>) => void;
}) {
  const query = useQuery(projectSummaryQueryOptions(filters));
  const [chosen, setChosen] = useState<DealCurrency | null>(null);

  if (query.isPending || query.isPlaceholderData) {
    return (
      <div
        role="status"
        className="grid shrink-0 gap-4 @min-[960px]/funnel:grid-cols-3 @min-[960px]/funnel:gap-6"
      >
        <span className="sr-only">Memuat ringkasan Funnel…</span>
        <Skeleton className="h-72 rounded-xl" />
        <Skeleton className="h-72 rounded-xl @min-[960px]/funnel:col-span-2" />
      </div>
    );
  }
  if (query.isError) {
    return (
      <QueryError error={query.error} onRetry={() => void query.refetch()} />
    );
  }
  const summary = query.data;
  if (summary.total === 0) {
    return (
      <p className="wrap-anywhere text-muted-foreground text-sm">
        Tidak ada data grafik untuk filter hasil ini. {scope}.
      </p>
    );
  }

  const currency =
    chosen ?? defaultCurrency(summary.statuses.map((status) => status.value));
  const products = topProducts(summary, currency);
  const hidden = products.length - MAX_PRODUCTS;
  const toggle = <K extends "funnel_status" | "product">(
    key: K,
    value: FunnelFilters[K],
  ) => onFilterChange({ [key]: filters[key] === value ? undefined : value });

  return (
    <section
      aria-label="Ringkasan Funnel"
      className="grid shrink-0 gap-4 @min-[960px]/funnel:grid-cols-3 @min-[960px]/funnel:gap-6"
    >
      <p className="wrap-anywhere text-muted-foreground text-sm @min-[960px]/funnel:col-span-3">
        Grafik untuk {formatNumber(summary.total)} deal. {scope}.
      </p>
      <Card className="min-w-0 gap-4 py-5">
        <ReportCardHeader
          title="Status Deal"
          info="Pilih status untuk mengubah filter hasil"
        />
        <CardContent>
          <DonutChart
            label="Jumlah Deal per Status"
            unit="deal"
            selected={filters.funnel_status}
            onSelect={(status) => toggle("funnel_status", status)}
            items={summary.statuses
              .filter(({ status, count }) => status !== "dropped" || count > 0)
              .map(({ status, count }) => ({
                key: status,
                label: FUNNEL_STATUS_LABELS[status],
                count,
                color: STATUS_COLOR[status],
              }))}
          />
        </CardContent>
      </Card>
      <Card className="min-w-0 gap-4 py-5 @min-[960px]/funnel:col-span-2">
        <ReportCardHeader
          title="Produk Teratas"
          info="Nilai deal dikelompokkan per produk. Kurs khusus brand digunakan jika tersedia."
          subtitle={
            summary.usd_idr_rate
              ? `Kurs Rp${formatNumber(summary.usd_idr_rate)} per US$1`
              : "Kurs tahun ini belum diatur. Rp dan US$ dihitung terpisah."
          }
          actions={<CurrencyToggle value={currency} onChange={setChosen} />}
        />
        <CardContent>
          {products.length === 0 ? (
            <p className="px-2 text-muted-foreground text-sm">
              Belum ada nilai deal dalam{" "}
              {currency === "IDR" ? "rupiah" : "dolar"} untuk filter ini.
            </p>
          ) : (
            <div className="flex flex-col gap-2">
              <BarList
                label="Nilai Deal per Produk"
                className="gap-x-6 sm:grid sm:auto-cols-fr sm:grid-flow-col sm:grid-rows-4"
                selected={filters.product}
                onSelect={(id) => toggle("product", id)}
                items={products.slice(0, MAX_PRODUCTS).map((product) => ({
                  key: product.product_id,
                  label: product.name,
                  note: `${formatNumber(product.count)} deal`,
                  value: pickMoney(product.value, currency),
                  text: formatCompactMoney(
                    pickMoney(product.value, currency),
                    currency,
                  ),
                }))}
              />
              {hidden > 0 ? (
                <p className="px-2 text-muted-foreground text-xs">
                  {hidden} produk lain tidak ditampilkan. Pakai filter Produk
                  untuk melihatnya.
                </p>
              ) : null}
            </div>
          )}
        </CardContent>
      </Card>
    </section>
  );
});
