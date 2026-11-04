import type { ActivityType } from "@shared/schemas/activity";
import { queryOptions } from "@tanstack/react-query";
import { api } from "./api";
import { unwrap } from "./api-error";
import { queryKeys } from "./query-keys";

/** Filter halaman Aktivitas dan timeline project, disimpan di search params URL. */
export type ActivityFilters = {
  tps?: string;
  type?: ActivityType;
  project?: string;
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
