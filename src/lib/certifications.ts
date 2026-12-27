import type { ExpiryStatus } from "@shared/expiry";
import type {
  CertificationKind,
  CertificationStatus,
  CertificationUpdateInput,
} from "@shared/schemas/certification";
import type { CertificationView } from "@shared/types";
import { queryOptions, useQueryClient } from "@tanstack/react-query";
import { useCallback } from "react";
import { api } from "./api";
import { unwrap } from "./api-error";
import { loadCertificationBatches } from "./certification-batches";
import { queryKeys } from "./query-keys";

/** Filter halaman Sertifikasi, disimpan di search params URL. */
export type CertificationFilters = {
  q?: string;
  tps?: string;
  issuer?: string;
  kind?: CertificationKind;
  status?: CertificationStatus;
  expiry?: ExpiryStatus;
};

/** `GET /api/certifications` dengan filter. Filter kosong berarti semua data. */
export function certificationsQueryOptions(
  filters: CertificationFilters,
  onProgress?: (count: number) => void,
) {
  const query: Record<string, string> = {};
  for (const [key, value] of Object.entries(filters)) {
    if (value) {
      query[key] = value;
    }
  }
  return queryOptions({
    queryKey: queryKeys.certifications.list(query),
    queryFn: ({ signal }) => {
      onProgress?.(0);
      return loadCertificationBatches(
        (offset) =>
          unwrap(api.api.certifications.$get({ query: { ...query, offset } })),
        signal,
        onProgress,
      );
    },
  });
}

/** Penerbit yang sudah pernah dipakai, untuk saran di form. */
export const certificationIssuersQueryOptions = queryOptions({
  queryKey: queryKeys.certifications.issuers,
  queryFn: () => unwrap(api.api.certifications.issuers.$get()),
});

/**
 * Simpan satu perubahan dari edit langsung di tabel Sertifikasi (PATCH yang
 * sama dengan dialog). Baris di daftar yang dimuat diganti respons server.
 */
export function useCertificationInlineSave() {
  const queryClient = useQueryClient();
  return useCallback(
    async (
      cert: CertificationView,
      patch: Partial<CertificationUpdateInput>,
    ) => {
      const saved = await unwrap(
        api.api.certifications[":id"].$patch({
          param: { id: cert.id },
          json: patch,
        }),
      );
      // Fetch list yang sedang jalan (mis. saat window fokus) bisa membawa
      // data lama dan menimpa baris yang baru disimpan: batalkan dulu.
      const listKey = [...queryKeys.certifications.all, "list"];
      await queryClient.cancelQueries({ queryKey: listKey });
      queryClient.setQueriesData<{ items: CertificationView[] }>(
        { queryKey: listKey },
        (old) =>
          old && "items" in old
            ? {
                ...old,
                items: old.items.map((item) =>
                  item.id === saved.id ? saved : item,
                ),
              }
            : old,
      );
      // Baris tetap di tempat (ala Notion), tapi list ditandai basi supaya
      // sort/filter dihitung ulang saat list dibuka atau difokuskan lagi.
      void queryClient.invalidateQueries({
        queryKey: listKey,
        refetchType: "none",
      });
      void queryClient.invalidateQueries({
        queryKey: queryKeys.certifications.issuers,
      });
      void queryClient.invalidateQueries({ queryKey: queryKeys.reports.all });
      return saved;
    },
    [queryClient],
  );
}
