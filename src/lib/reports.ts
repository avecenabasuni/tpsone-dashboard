import { queryOptions } from "@tanstack/react-query";
import { api } from "./api";
import { unwrap } from "./api-error";
import { queryKeys } from "./query-keys";

/** `GET /api/reports/summary`. `tps` kosong berarti semua TPS (Management View). */
export function reportQueryOptions(month: string, tps?: string) {
  return queryOptions({
    queryKey: queryKeys.reports.summary(month, tps ?? null),
    queryFn: () =>
      unwrap(
        api.api.reports.summary.$get({
          query: tps ? { month, tps } : { month },
        }),
      ),
    // Only a period change may reuse the previous report.
    placeholderData: (data, previous) =>
      previous?.queryKey[0] === queryKeys.reports.all[0] &&
      previous.queryKey[3].tps === (tps ?? null)
        ? data
        : undefined,
  });
}
