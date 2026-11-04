import { queryOptions } from "@tanstack/react-query";
import { api } from "./api";
import { queryKeys } from "./query-keys";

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
    return res.json();
  },
  staleTime: 30_000,
  retry: false,
});
