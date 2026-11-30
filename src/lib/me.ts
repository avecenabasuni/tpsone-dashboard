import { type QueryClient, queryOptions } from "@tanstack/react-query";
import { api } from "./api";
import { queryKeys } from "./query-keys";
import { setSelected } from "./tenant-selection";

/** `GET /api/me` membalas 401: tidak ada session valid atau akun nonaktif. */
export class UnauthorizedError extends Error {
  constructor() {
    super("Silakan masuk terlebih dahulu.");
    this.name = "UnauthorizedError";
  }
}

/**
 * Actor dan flag izin dari `/api/me`. Dipakai route guard dan halaman. Respons
 * ini juga memeriksa personnel aktif di server, jadi lebih akurat daripada
 * sekadar mengecek cookie session di browser.
 */
export const meQueryOptions = queryOptions({
  queryKey: queryKeys.me,
  queryFn: async () => {
    const res = await api.api.me.$get();
    const status: number = res.status;
    if (status === 401) throw new UnauthorizedError();
    if (!res.ok) throw new Error("Gagal memuat data akun.");
    const me = await res.json();
    // Pilihan_Tenant di memori selalu mengikuti hasil server (Req 9.3).
    setSelected(me.tenants.selected);
    return me;
  },
  staleTime: 30_000,
  retry: false,
});

/**
 * Simpan Pilihan_Tenant ke server. Sesudah berhasil, `selected` di memori
 * diganti dan semua query dimuat ulang dengan header baru.
 */
export async function saveTenantSelection(
  queryClient: QueryClient,
  tenantIds: string[],
): Promise<void> {
  const res = await api.api.me["tenant-selection"].$put({
    json: { tenant_ids: tenantIds },
  });
  if (!res.ok) throw new Error("Gagal menyimpan pilihan tim.");
  const { selected } = await res.json();
  setSelected(selected);
  await queryClient.invalidateQueries();
}
