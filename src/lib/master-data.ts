import { queryOptions } from "@tanstack/react-query";
import { api } from "./api";
import { unwrap } from "./api-error";
import { queryKeys } from "./query-keys";

/** Daftar produk. `activeOnly` untuk pilihan form. */
export function productsQueryOptions(activeOnly: boolean) {
  return queryOptions({
    queryKey: queryKeys.products.list(activeOnly),
    queryFn: () =>
      unwrap(
        api.api.products.$get({ query: { active: activeOnly ? "1" : "0" } }),
      ),
  });
}

/** Daftar divisi penjualan. */
export const divisionsQueryOptions = queryOptions({
  queryKey: queryKeys.divisions.all,
  queryFn: () => unwrap(api.api.divisions.$get()),
});

/** Daftar personnel. `includeInactive` hanya untuk admin. */
export function personnelQueryOptions(includeInactive: boolean) {
  return queryOptions({
    queryKey: queryKeys.personnel.list(includeInactive),
    queryFn: () =>
      unwrap(
        api.api.personnel.$get({
          query: { include_inactive: includeInactive ? "1" : "0" },
        }),
      ),
  });
}
