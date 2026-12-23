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
