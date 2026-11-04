import type { ExpiryStatus } from "@shared/expiry";
import type {
  CertificationKind,
  CertificationStatus,
} from "@shared/schemas/certification";
import { queryOptions } from "@tanstack/react-query";
import { api } from "./api";
import { unwrap } from "./api-error";
import { queryKeys } from "./query-keys";

/** Filter halaman Sertifikasi, disimpan di search params URL. */
export type CertificationFilters = {
  tps?: string;
  issuer?: string;
  kind?: CertificationKind;
  status?: CertificationStatus;
  expiry?: ExpiryStatus;
};

/** `GET /api/certifications` dengan filter. Filter kosong berarti semua data. */
export function certificationsQueryOptions(filters: CertificationFilters) {
  const query: Record<string, string> = {};
  for (const [key, value] of Object.entries(filters)) {
    if (value) {
      query[key] = value;
    }
  }
  return queryOptions({
    queryKey: queryKeys.certifications.list(query),
    queryFn: () => unwrap(api.api.certifications.$get({ query })),
  });
}

/** Penerbit yang sudah pernah dipakai, untuk saran di form. */
export const certificationIssuersQueryOptions = queryOptions({
  queryKey: queryKeys.certifications.issuers,
  queryFn: () => unwrap(api.api.certifications.issuers.$get()),
});
