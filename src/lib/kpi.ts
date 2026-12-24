import { queryOptions, useQueryClient } from "@tanstack/react-query";
import { api } from "./api";
import { unwrap } from "./api-error";
import { queryKeys } from "./query-keys";

export function kpisQueryOptions(year: number) {
  return queryOptions({
    queryKey: queryKeys.kpis.year(year),
    queryFn: () => unwrap(api.api.kpis.$get({ query: { year: String(year) } })),
  });
}

/** Dipanggil setelah rencana atau capaian berubah: halaman Hoshin dan dashboard. */
export function useRefreshKpis() {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: queryKeys.kpis.all });
}
