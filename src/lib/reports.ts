import { keepPreviousData, queryOptions } from "@tanstack/react-query";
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
    // Ganti bulan: angka lama tetap tampil (diredupkan) sampai yang baru tiba,
    // bukan kembali ke skeleton.
    placeholderData: keepPreviousData,
  });
}
