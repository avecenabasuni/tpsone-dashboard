import { queryOptions } from "@tanstack/react-query";
import { api } from "./api";
import { unwrap } from "./api-error";
import { queryKeys } from "./query-keys";

/** Filter halaman Aktivitas, disimpan di search params URL. `type` = id tipe. */
export type ActivityFilters = {
  tps?: string;
  type?: string;
  from?: string;
  to?: string;
};

/** `GET /api/activities` dengan filter. Filter kosong berarti semua data. */
export function activitiesQueryOptions(filters: ActivityFilters) {
  const query: Record<string, string> = {};
  for (const [key, value] of Object.entries(filters)) {
    if (value) {
      query[key] = value;
    }
  }
  return queryOptions({
    queryKey: queryKeys.activities.list(query),
    queryFn: () => unwrap(api.api.activities.$get({ query })),
  });
}

/** Semua tipe aktivitas (`GET /api/activity-types` tanpa kata kunci), untuk filter. */
export const activityTypesQueryOptions = queryOptions({
  queryKey: queryKeys.activityTypes.list,
  queryFn: () => unwrap(api.api["activity-types"].$get({ query: { q: "" } })),
  staleTime: 60_000,
});
