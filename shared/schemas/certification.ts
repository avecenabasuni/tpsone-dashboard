// Schema zod training dan sertifikasi. Dipakai route (validasi di boundary) dan
// form UI. Agnostik runtime.
//
// Tanggal "tidak di masa depan" untuk status selesai bergantung pada hari ini,
// jadi dicek di service dengan `ctx.now` (lihat `worker/services/certifications.ts`).
import { z } from "zod";
import { EXPIRY_STATUSES } from "../expiry";
import { idParamSchema, isoDateSchema, listSearchFields } from "./common";

export const CERTIFICATION_KINDS = ["training", "certification"] as const;
export type CertificationKind = (typeof CERTIFICATION_KINDS)[number];
export const KIND_LABELS: Record<CertificationKind, string> = {
  training: "Pelatihan",
  certification: "Sertifikasi",
};

/** Semua status yang dikenal. Status yang diizinkan bergantung pada tipe. */
export const CERTIFICATION_STATUSES = [
  "planned",
  "ongoing",
  "done",
  "pass",
  "failed",
] as const;
export type CertificationStatus = (typeof CERTIFICATION_STATUSES)[number];
export const STATUS_LABELS: Record<CertificationStatus, string> = {
  planned: "Terjadwal",
  ongoing: "Berlangsung",
  done: "Selesai",
  pass: "Lulus",
  failed: "Tidak lulus",
};

/** Status training yang diizinkan (requirements 8.2). */
export const TRAINING_STATUSES = ["planned", "ongoing", "done"] as const;
/** Status sertifikasi yang diizinkan (requirements 8.3). */
export const CERTIFICATION_ONLY_STATUSES = [
  "planned",
  "ongoing",
  "pass",
  "failed",
] as const;

/** Status yang berarti sudah terjadi, sehingga tanggalnya tidak boleh di masa depan. */
export const FINISHED_STATUSES: readonly CertificationStatus[] = [
  "done",
  "pass",
  "failed",
];

/** Batas baris daftar training/sertifikasi dalam satu respons (tanpa pagination). */
export const CERTIFICATION_LIST_LIMIT = 200;

export const ISSUER_MAX = 100;
export const NAME_MAX = 200;

const issuerSchema = z
  .string({ error: "Penerbit wajib diisi." })
  .trim()
  .min(1, { error: "Penerbit wajib diisi." })
  .max(ISSUER_MAX, { error: `Penerbit maks ${ISSUER_MAX} karakter.` });

const nameSchema = z
  .string({ error: "Nama wajib diisi." })
  .trim()
  .min(1, { error: "Nama wajib diisi." })
  .max(NAME_MAX, { error: `Nama maks ${NAME_MAX} karakter.` });

const productIdSchema = z
  .string({ error: "Produk tidak valid." })
  .trim()
  .min(1, { error: "Produk tidak valid." })
  .max(64, { error: "Produk tidak valid." })
  .nullish();

const EXPIRY_MESSAGE = "Expiry harus lebih besar dari tanggal.";

const baseFields = {
  /** Wajib untuk manager dan admin. Diabaikan untuk staff (service memakai actor). */
  personnel_id: z
    .string({ error: "Personnel tidak valid." })
    .trim()
    .min(1, { error: "Personnel tidak valid." })
    .max(64, { error: "Personnel tidak valid." })
    .optional(),
  issuer: issuerSchema,
  product_id: productIdSchema,
  name: nameSchema,
  date: isoDateSchema,
  expiry: isoDateSchema.nullish(),
};

/**
 * Body `POST /api/certifications`. Discriminated union berdasarkan `kind`,
 * sehingga status yang tidak cocok dengan tipe ditolak dengan field `status`.
 */
export const certificationCreateSchema = z
  .discriminatedUnion("kind", [
    z.object({
      ...baseFields,
      kind: z.literal("training"),
      status: z.enum(TRAINING_STATUSES, {
        error: "Status training harus planned, ongoing, atau done.",
      }),
    }),
    z.object({
      ...baseFields,
      kind: z.literal("certification"),
      status: z.enum(CERTIFICATION_ONLY_STATUSES, {
        error: "Status sertifikasi harus planned, ongoing, pass, atau failed.",
      }),
    }),
  ])
  .refine((value) => !value.expiry || value.expiry > value.date, {
    path: ["expiry"],
    error: EXPIRY_MESSAGE,
  });

/**
 * Body `PATCH /api/certifications/:id`. Semua field opsional. Kombinasi
 * tipe, status, dan tanggal dicek ulang di service terhadap data lengkap.
 */
export const certificationUpdateSchema = z
  .object({
    kind: z
      .enum(CERTIFICATION_KINDS, { error: "Tipe tidak dikenal." })
      .optional(),
    issuer: issuerSchema.optional(),
    product_id: productIdSchema,
    name: nameSchema.optional(),
    status: z
      .enum(CERTIFICATION_STATUSES, { error: "Status tidak dikenal." })
      .optional(),
    date: isoDateSchema.optional(),
    expiry: isoDateSchema.nullish(),
  })
  .refine((value) => Object.values(value).some((v) => v !== undefined), {
    error: "Tidak ada perubahan yang dikirim.",
  });

export const certificationParamSchema = idParamSchema;

/** Query `GET /api/certifications`. Semua filter opsional. */
export const certificationListQuerySchema = z.object({
  ...listSearchFields,
  offset: z
    .string()
    .regex(/^\d+$/)
    .transform(Number)
    .pipe(z.int().max(2147483647))
    .optional(),
  tps: z.string().trim().max(64).optional(),
  issuer: z.string().trim().max(ISSUER_MAX).optional(),
  kind: z
    .enum(CERTIFICATION_KINDS, { error: "Tipe tidak dikenal." })
    .optional(),
  status: z
    .enum(CERTIFICATION_STATUSES, { error: "Status tidak dikenal." })
    .optional(),
  expiry: z
    .enum(EXPIRY_STATUSES, { error: "Status expiry tidak dikenal." })
    .optional(),
});

export type CertificationCreateInput = z.output<
  typeof certificationCreateSchema
>;
export type CertificationUpdateInput = z.output<
  typeof certificationUpdateSchema
>;
export type CertificationListQuery = z.output<
  typeof certificationListQuerySchema
>;
