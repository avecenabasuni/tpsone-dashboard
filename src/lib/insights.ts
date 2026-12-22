import { queryOptions } from "@tanstack/react-query";
import { api } from "./api";
import { unwrap } from "./api-error";
import { queryKeys } from "./query-keys";

const compact = new Intl.NumberFormat("id-ID", {
  notation: "compact",
  maximumFractionDigits: 1,
});

/** "Rp 1,2 M" / "US$85 rb": ringkas untuk kartu dan sumbu grafik. */
export function formatCompactMoney(value: number, currency: "IDR" | "USD") {
  return currency === "IDR"
    ? `Rp ${compact.format(value)}`
    : `US$${compact.format(value)}`;
}

/** Tahun dan kuartal dari bulan laporan (`YYYY-MM` atau `ALL` = hari ini). */
export function quarterOfMonth(month: string, today: string) {
  const source = /^\d{4}-\d{2}$/.test(month) ? month : today.slice(0, 7);
  const year = Number(source.slice(0, 4));
  const quarter = Math.floor((Number(source.slice(5, 7)) - 1) / 3) + 1;
  return { year, quarter };
}

export function insightsQueryOptions(year: number, quarter: number) {
  return queryOptions({
    queryKey: queryKeys.reports.insights(year, quarter),
    queryFn: () =>
      unwrap(
        api.api.reports.insights.$get({
          query: { year: String(year), quarter: String(quarter) },
        }),
      ),
  });
}

export function monthlyWonQueryOptions(year: number) {
  return queryOptions({
    queryKey: queryKeys.reports.monthlyWon(year),
    queryFn: () =>
      unwrap(
        api.api.reports["monthly-won"].$get({ query: { year: String(year) } }),
      ),
  });
}

export function targetsQueryOptions(year: number) {
  return queryOptions({
    queryKey: queryKeys.targets(year),
    queryFn: () =>
      unwrap(api.api.targets.$get({ query: { year: String(year) } })),
  });
}
