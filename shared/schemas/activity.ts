// Schema zod aktivitas dan evidence. Dipakai route (validasi di boundary) dan
// form UI. Agnostik runtime.
import { z } from "zod";
import { normalizeName } from "../normalize";
import { idParamSchema, isoDateSchema, listSearchFields } from "./common";

/**
 * Tipe aktivitas adalah master data (`activity_types`, migrasi 0016). Semua
 * pengguna login boleh menambah tipe baru lewat find-or-create, sama seperti
 * customer dan sales. Tipe awal (Meeting, Extra Miles, Out of Scope, dll.)
 * di-seed di migrasi.
 */
export const ACTIVITY_TYPE_NAME_MAX = 60;

/** Nama tipe aktivitas baru. Wajib menyisakan huruf/angka setelah dinormalisasi. */
export const activityTypeNameSchema = z.object({
  name: z
    .string({ error: "Nama tipe wajib diisi." })
    .trim()
    .min(1, { error: "Nama tipe wajib diisi." })
    .max(ACTIVITY_TYPE_NAME_MAX, {
      error: `Nama tipe maksimal ${ACTIVITY_TYPE_NAME_MAX} karakter.`,
    })
    .refine((value) => normalizeName(value) !== "", {
      error: "Nama tipe harus berisi huruf atau angka.",
    }),
});

export type ActivityTypeNameInput = z.output<typeof activityTypeNameSchema>;

/** Batas baris daftar aktivitas dalam satu respons (tanpa pagination). */
export const ACTIVITY_LIST_LIMIT = 200;

/** Batas jumlah link bukti manual per aktivitas. */
export const MAX_EVIDENCE_LINKS = 5;

/** Link bukti manual. Hanya `https://` yang diterima (requirements 7.5). */
const evidenceLinkSchema = z
  .string({ error: "Link bukti tidak valid." })
  .trim()
  .max(2000, { error: "Link bukti maks 2.000 karakter." })
  .refine(
    (value) => {
      try {
        return new URL(value).protocol === "https:";
      } catch {
        return false;
      }
    },
    { error: "Link bukti harus berupa URL https://." },
  );

const summarySchema = z
  .string({ error: "Ringkasan wajib diisi." })
  .trim()
  .min(1, { error: "Ringkasan wajib diisi." })
  .max(2000, { error: "Ringkasan maks 2.000 karakter." });

/** Id tipe aktivitas dari `activity_types`. Keberadaannya dicek di service. */
const activityTypeIdSchema = z
  .string({ error: "Tipe aktivitas wajib dipilih." })
  .trim()
  .min(1, { error: "Tipe aktivitas wajib dipilih." })
  .max(64, { error: "Tipe aktivitas tidak dikenal." });

/**
 * Body `POST /api/activities`. `personnel_id` wajib untuk manager dan admin, dan
 * diabaikan untuk staff (service memakai actor). Project bersifat opsional.
 */
export const activityCreateSchema = z.object({
  allow_duplicate: z.boolean().optional(),
  project_id: z.string().min(1).max(64).nullable().optional(),
  /**
   * Tenant aktivitas baru. Wajib jika Pilihan_Tenant berisi lebih dari satu
   * Tenant, dan harus salah satu Tenant itu (dicek di service).
   */
  tenant_id: z
    .string({ error: "Tim tidak valid." })
    .trim()
    .min(1, { error: "Tim tidak valid." })
    .max(64, { error: "Tim tidak valid." })
    .optional(),
  personnel_id: z
    .string({ error: "Personnel tidak valid." })
    .trim()
    .min(1, { error: "Personnel tidak valid." })
    .max(64, { error: "Personnel tidak valid." })
    .optional(),
  type_id: activityTypeIdSchema,
  date: isoDateSchema,
  summary: summarySchema,
  evidence_links: z
    .array(evidenceLinkSchema)
    .max(MAX_EVIDENCE_LINKS, {
      error: `Maksimal ${MAX_EVIDENCE_LINKS} link bukti.`,
    })
    .optional(),
});

/** Body `PATCH /api/activities/:id`. Personnel tidak bisa dipindah. */
export const activityUpdateSchema = z
  .object({
    project_id: z.string().min(1).max(64).nullable().optional(),
    type_id: activityTypeIdSchema.optional(),
    date: isoDateSchema.optional(),
    summary: summarySchema.optional(),
  })
  .refine((value) => Object.keys(value).length > 0, {
    error: "Tidak ada perubahan yang dikirim.",
  });

/** Parameter path `:id` (aktivitas). */
export const activityParamSchema = idParamSchema;

/** Query `GET /api/activities`. Tanggal dan filter opsional. */
export const activityListQuerySchema = z.object({
  ...listSearchFields,
  offset: z
    .string()
    .regex(/^\d+$/)
    .transform(Number)
    .pipe(z.int().max(2147483647))
    .optional(),
  project_id: z.string().min(1).max(64).optional(),
  tps: z.string().trim().max(64).optional(),
  type: z.string().trim().max(64).optional(),
  from: isoDateSchema.optional(),
  to: isoDateSchema.optional(),
});

export type ActivityCreateInput = z.output<typeof activityCreateSchema>;
export type ActivityUpdateInput = z.output<typeof activityUpdateSchema>;
export type ActivityListQuery = z.output<typeof activityListQuerySchema>;
