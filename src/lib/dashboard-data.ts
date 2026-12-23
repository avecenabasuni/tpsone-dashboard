// Query dashboard PS, TPS, dan target.
import { keepPreviousData, queryOptions } from "@tanstack/react-query";
import { api } from "./api";
import { unwrap } from "./api-error";
import type { DashboardScope } from "./dashboard-views";
import { queryKeys } from "./query-keys";

function toQuery({ year, quarter, division, owner }: DashboardScope) {
  return {
    year: String(year),
    quarter: String(quarter),
    ...(division ? { division } : {}),
    ...(owner ? { owner } : {}),
  };
}

export function commercialQueryOptions(scope: DashboardScope) {
  const query = toQuery(scope);
  return queryOptions({
    queryKey: queryKeys.reports.commercial(query),
    queryFn: () => unwrap(api.api.reports.commercial.$get({ query })),
    placeholderData: keepPreviousData,
  });
}

export function technicalQueryOptions(scope: DashboardScope) {
  const query = toQuery(scope);
  return queryOptions({
    queryKey: queryKeys.reports.technical(query),
    queryFn: () => unwrap(api.api.reports.technical.$get({ query })),
    placeholderData: keepPreviousData,
  });
}

export function targetInsightsQueryOptions(scope: DashboardScope) {
  const { owner: _, ...query } = toQuery(scope);
  return queryOptions({
    queryKey: queryKeys.reports.insights(query),
    queryFn: () => unwrap(api.api.reports.insights.$get({ query })),
    placeholderData: keepPreviousData,
  });
}
