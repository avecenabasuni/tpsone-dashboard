import { queryOptions } from "@tanstack/react-query";
import { api } from "./api";
import { unwrap } from "./api-error";
import { queryKeys } from "./query-keys";

/** Daftar produk. `activeOnly` untuk pilihan form. */
export function productsQueryOptions(activeOnly: boolean, tenantId?: string) {
  return queryOptions({
    queryKey: queryKeys.products.list(activeOnly, tenantId),
    queryFn: () =>
      unwrap(
        api.api.products.$get({
          query: {
            active: activeOnly ? "1" : "0",
            ...(tenantId ? { tenant_id: tenantId } : {}),
          },
        }),
      ),
  });
}

/** Daftar divisi penjualan. */
export const divisionsQueryOptions = queryOptions({
  queryKey: queryKeys.divisions.all,
  queryFn: () => unwrap(api.api.divisions.$get()),
});

/** Daftar personnel. `includeInactive` hanya untuk admin. */
export function personnelQueryOptions(
  includeInactive: boolean,
  tenantId?: string,
) {
  return queryOptions({
    queryKey: queryKeys.personnel.list(includeInactive, tenantId),
    queryFn: () =>
      unwrap(
        api.api.personnel.$get({
          query: {
            include_inactive: includeInactive ? "1" : "0",
            ...(tenantId ? { tenant_id: tenantId } : {}),
          },
        }),
      ),
  });
}
