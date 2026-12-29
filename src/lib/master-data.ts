import type { ProductView } from "@shared/types";
import { queryOptions } from "@tanstack/react-query";
import { api } from "./api";
import { unwrap } from "./api-error";
import { queryKeys } from "./query-keys";

/** Filter Funnel mencakup semua produk dengan kunci brand yang sama. */
export function brandOptions(
  products: readonly ProductView[],
  selected?: string,
) {
  const byBrand = new Map<string, ProductView>();
  for (const product of products) {
    const key = product.brand_key ?? product.id;
    if (!byBrand.has(key) || product.id === selected) byBrand.set(key, product);
  }
  return [...byBrand.values()].map((p) => ({
    value: p.id,
    label: p.name,
    team: p.brand_key ? undefined : p.tenant.name,
  }));
}

/** Daftar produk. `activeOnly` untuk pilihan form. */
export function productsQueryOptions(activeOnly: boolean, tenantId?: string) {
  return queryOptions({
    queryKey: queryKeys.products.list(activeOnly, tenantId),
    staleTime: 30_000,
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
  staleTime: 30_000,
  queryFn: () => unwrap(api.api.divisions.$get()),
});

/** Daftar personnel. `includeInactive` hanya untuk admin. */
export function personnelQueryOptions(
  includeInactive: boolean,
  tenantId?: string,
) {
  return queryOptions({
    queryKey: queryKeys.personnel.list(includeInactive, tenantId),
    staleTime: 30_000,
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
