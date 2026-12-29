import { queryOptions } from "@tanstack/react-query";
import { TENANT_HEADER } from "../../shared/tenant";
import { api } from "./api";
import { unwrap } from "./api-error";
import { queryKeys } from "./query-keys";

/** `GET /api/reports/summary`. `tps` kosong berarti semua TPS (Management View). */
export function reportQueryOptions(
  month: string,
  tps?: string,
  teamIds?: readonly string[],
) {
  // A dashboard can narrow the global selection without changing other pages.
  const teams = teamIds?.slice().sort().join(",");
  return queryOptions({
    queryKey: queryKeys.reports.summary(month, tps ?? null, teams),
    // Never turn an empty intersection into an unfiltered request.
    enabled: teams !== "",
    queryFn: () =>
      unwrap(
        api.api.reports.summary.$get(
          {
            query: tps ? { month, tps } : { month },
          },
          teams !== undefined
            ? { headers: { [TENANT_HEADER]: teams } }
            : undefined,
        ),
      ),
    // Only a period change may reuse the previous report.
    placeholderData: (data, previous) =>
      previous?.queryKey[0] === queryKeys.reports.all[0] &&
      previous.queryKey[3].teams === teams &&
      previous.queryKey[3].tps === (tps ?? null)
        ? data
        : undefined,
  });
}
