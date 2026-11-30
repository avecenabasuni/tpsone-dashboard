// Schema zod Tenant (tim). Dipakai Worker (validasi header dan body) dan UI
// (form). Agnostik runtime: tanpa DOM dan tanpa API Workers.
import { z } from "zod";
import {
  TENANT_HEADER_MAX_IDS,
  TENANT_HEADER_MIN_IDS,
  TENANT_ID_MAX_LENGTH,
  TENANT_NAME_MAX,
  TENANT_NAME_MIN,
} from "../tenant";

/** Pesan untuk header `X-Tenant-Ids` yang formatnya salah. */
export const TENANT_HEADER_INVALID_MESSAGE = "Pilihan tim tidak valid.";

/** Pesan 403 untuk Tenant di luar Tenant_Akses. Client memakainya untuk mengenali pilihan basi. */
export const TENANT_FORBIDDEN_MESSAGE =
  "Anda tidak punya akses ke tim yang dipilih.";

/** Satu ID Tenant: 1 sampai 64 karakter tanpa spasi di tepi. */
export const tenantIdSchema = z
  .string({ error: TENANT_HEADER_INVALID_MESSAGE })
  .trim()
  .min(1, { error: TENANT_HEADER_INVALID_MESSAGE })
  .max(TENANT_ID_MAX_LENGTH, { error: TENANT_HEADER_INVALID_MESSAGE });

/**
 * Nilai header `X-Tenant-Ids`: ID dipisah koma, setiap ID 1 sampai 64
 * karakter. Duplikat dibuang (urutan kemunculan pertama), lalu jumlahnya wajib
 * 1 sampai 100. Segmen kosong (contoh `a,,b` atau header kosong) membuat header
 * tidak valid.
 */
export const tenantHeaderSchema = z
  .string({ error: TENANT_HEADER_INVALID_MESSAGE })
  .transform((value) => value.split(","))
  .pipe(z.array(tenantIdSchema))
  .transform((ids) => [...new Set(ids)])
  .pipe(
    z
      .array(z.string())
      .min(TENANT_HEADER_MIN_IDS, { error: TENANT_HEADER_INVALID_MESSAGE })
      .max(TENANT_HEADER_MAX_IDS, { error: TENANT_HEADER_INVALID_MESSAGE }),
  );

/** Body `PUT /api/me/tenant-selection`: 1 sampai 100 ID Tenant. */
export const tenantSelectionBodySchema = z.object({
  tenant_ids: z
    .array(tenantIdSchema)
    .min(TENANT_HEADER_MIN_IDS, { error: TENANT_HEADER_INVALID_MESSAGE })
    .max(TENANT_HEADER_MAX_IDS, { error: TENANT_HEADER_INVALID_MESSAGE }),
});

/** Nama Tenant: 1 sampai 60 karakter setelah spasi di tepi dibuang. */
export const tenantNameSchema = z
  .string({ error: "Nama tim wajib diisi." })
  .trim()
  .min(TENANT_NAME_MIN, { error: "Nama tim wajib diisi." })
  .max(TENANT_NAME_MAX, {
    error: `Nama tim maksimal ${TENANT_NAME_MAX} karakter.`,
  });

/** Body `POST /api/tenants` dan `PATCH /api/tenants/:id`. */
export const tenantNameBodySchema = z.object({ name: tenantNameSchema });
export type TenantNameBody = z.infer<typeof tenantNameBodySchema>;
