import { queryOptions, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "@tanstack/react-router";
import { api } from "./api";
import { unwrap } from "./api-error";
import { queryKeys } from "./query-keys";

/** Semua Tenant untuk Settings > Tim (Admin_Global). */
export const tenantsQueryOptions = queryOptions({
  queryKey: queryKeys.tenants.list,
  queryFn: () => unwrap(api.api.tenants.$get()),
});

/**
 * Muat ulang data sesudah mutasi Tenant atau keanggotaan: daftar Tenant,
 * `/api/me` (Tenant_Akses untuk picker), dan route context yang memegang `me`.
 */
export function useRefreshTenants() {
  const queryClient = useQueryClient();
  const router = useRouter();
  return async () => {
    await queryClient.invalidateQueries({ queryKey: queryKeys.tenants.all });
    await queryClient.invalidateQueries({ queryKey: queryKeys.me });
    await router.invalidate();
  };
}
