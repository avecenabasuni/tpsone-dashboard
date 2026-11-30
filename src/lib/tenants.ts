import { queryOptions, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "@tanstack/react-router";
import { TENANT_HEADER } from "../../shared/tenant";
import { api } from "./api";
import { unwrap } from "./api-error";
import { queryKeys } from "./query-keys";

/** Semua Tenant untuk Settings > Tim (Admin_Global). */
export const tenantsQueryOptions = queryOptions({
  queryKey: queryKeys.tenants.list,
  queryFn: () => unwrap(api.api.tenants.$get()),
});

/** Semua keanggotaan (aktif dan nonaktif) satu Tenant. */
export function tenantMembersQueryOptions(tenantId: string) {
  return queryOptions({
    queryKey: queryKeys.tenants.members(tenantId),
    queryFn: () =>
      unwrap(api.api.tenants[":id"].members.$get({ param: { id: tenantId } })),
  });
}

/**
 * Produk aktif satu Tenant aktif. Header `X-Tenant-Ids` diisi Tenant itu,
 * supaya Admin_Global bisa memuat produk Tenant yang tidak sedang dipilih di
 * topbar. Server tetap memvalidasi header terhadap Tenant_Akses.
 */
export function tenantProductsQueryOptions(tenantId: string) {
  return queryOptions({
    queryKey: queryKeys.tenants.products(tenantId),
    queryFn: () =>
      unwrap(
        api.api.products.$get(
          { query: { active: "1", tenant_id: tenantId } },
          { headers: { [TENANT_HEADER]: tenantId } },
        ),
      ),
  });
}

/** Semua personnel aktif, termasuk yang tanpa keanggotaan (Admin_Global). */
export const allPersonnelQueryOptions = queryOptions({
  queryKey: queryKeys.tenants.personnelOptions,
  queryFn: () =>
    unwrap(
      api.api.personnel.$get({
        query: { scope: "all", include_inactive: "0" },
      }),
    ),
});

/**
 * Muat ulang data sesudah mutasi Tenant atau keanggotaan: daftar Tenant dan
 * anggota, daftar personnel, `/api/me` (Tenant_Akses untuk picker), dan route
 * context yang memegang `me`.
 */
export function useRefreshTenants() {
  const queryClient = useQueryClient();
  const router = useRouter();
  return async () => {
    await queryClient.invalidateQueries({ queryKey: queryKeys.tenants.all });
    await queryClient.invalidateQueries({ queryKey: queryKeys.personnel.all });
    await queryClient.invalidateQueries({ queryKey: queryKeys.me });
    await router.invalidate();
  };
}
