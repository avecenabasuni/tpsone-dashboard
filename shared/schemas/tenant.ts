// Schema zod Tenant (tim). Dipakai Worker (validasi header dan body) dan UI
// (form). Agnostik runtime: tanpa DOM dan tanpa API Workers.
import { z } from "zod";
import {
  TEAM_DIVISIONS,
  TENANT_DIVISIONS,
  TENANT_HEADER_MAX_IDS,
  TENANT_HEADER_MIN_IDS,
  TENANT_ID_MAX_LENGTH,
  TENANT_NAME_MAX,
  TENANT_NAME_MIN,
} from "../tenant";
import { productIdsSchema } from "./personnel";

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

/** Divisi Tenant: `tps` atau `ps`. */
export const tenantDivisionSchema = z.enum(TENANT_DIVISIONS, {
  error: "Divisi harus TPS atau PS.",
});

/**
 * Body `POST /api/tenants` dan `PATCH /api/tenants/:id`. `division` kosong saat
 * membuat berarti TPS; saat mengubah berarti divisi tidak diganti.
 */
export const tenantBodySchema = z.object({
  name: tenantNameSchema,
  division: tenantDivisionSchema.optional(),
});
export type TenantBody = z.infer<typeof tenantBodySchema>;

/** Body yang sama di API Rust, dengan divisi Marketing. */
export const teamBodySchema = z.object({
  name: tenantNameSchema,
  division: z
    .enum(TEAM_DIVISIONS, { error: "Divisi harus TPS, PS, atau Marketing." })
    .optional(),
});
export type TeamBody = z.infer<typeof teamBodySchema>;

/** Pesan jika `confirm_name` tidak sama persis dengan nama Tenant (Req 17.3). */
export const TENANT_CONFIRM_NAME_MESSAGE = "Nama tim tidak sama.";

/**
 * Body `DELETE /api/tenants/:id`. Nama diketik ulang dan dibandingkan sama
 * persis di server, jadi sengaja tanpa `trim()` (spasi tambahan ditolak).
 */
export const tenantDeleteBodySchema = z.object({
  confirm_name: z
    .string({ error: TENANT_CONFIRM_NAME_MESSAGE })
    .max(200, { error: TENANT_CONFIRM_NAME_MESSAGE }),
});
export type TenantDeleteBody = z.infer<typeof tenantDeleteBodySchema>;

const memberIdSchema = z
  .string({ error: "ID tidak valid." })
  .trim()
  .min(1, { error: "ID tidak valid." })
  .max(64, { error: "ID tidak valid." });

/** Param `/api/tenants/:id/members/:personnelId`. */
export const tenantMemberParamSchema = z.object({
  id: memberIdSchema,
  personnelId: memberIdSchema,
});

/**
 * Body `POST /api/tenants/:id/members`. Staff wajib `product_ids` minimal 1
 * produk aktif Tenant itu (dicek di service, karena bergantung pada role).
 */
export const tenantMemberAddSchema = z.object({
  personnel_id: memberIdSchema,
  product_ids: productIdsSchema.default([]),
  is_tenant_admin: z
    .boolean({ error: "is_tenant_admin harus true atau false." })
    .default(false),
});

/**
 * Body `PATCH /api/tenants/:id/members/:personnelId`. `product_ids` hanya
 * dipakai saat mengaktifkan kembali keanggotaan; penugasan Anggota aktif
 * diubah lewat `PUT /api/personnel/:id/products`. Menonaktifkan keanggotaan
 * mencabut peran dan melepas produk, jadi tidak bisa digabung keduanya.
 */
export const tenantMemberUpdateSchema = z
  .object({
    active: z.boolean({ error: "active harus true atau false." }).optional(),
    is_tenant_admin: z
      .boolean({ error: "is_tenant_admin harus true atau false." })
      .optional(),
    product_ids: productIdsSchema.optional(),
  })
  .refine((value) => Object.values(value).some((v) => v !== undefined), {
    error: "Tidak ada perubahan yang dikirim.",
  })
  .superRefine((value, ctx) => {
    if (value.active !== false) return;
    if (value.is_tenant_admin === true) {
      ctx.addIssue({
        code: "custom",
        path: ["is_tenant_admin"],
        message: "Keanggotaan nonaktif tidak bisa menjadi admin tim.",
      });
    }
    if (value.product_ids !== undefined) {
      ctx.addIssue({
        code: "custom",
        path: ["product_ids"],
        message: "Menonaktifkan keanggotaan melepas semua produk di tim ini.",
      });
    }
  });

export type TenantMemberAddInput = z.output<typeof tenantMemberAddSchema>;
export type TenantMemberUpdateInput = z.output<typeof tenantMemberUpdateSchema>;
