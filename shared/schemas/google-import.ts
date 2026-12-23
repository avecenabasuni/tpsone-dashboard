// Import pintar dari Google (Calendar/Gmail) milik user sendiri. Agnostik
// runtime: dipakai route (validasi) dan UI.
import { z } from "zod";
import { FUNNEL_STATUSES } from "../funnel-status";
import { CERTIFICATION_KINDS, CERTIFICATION_STATUSES } from "./certification";
import { DEAL_CURRENCIES } from "./project";

export const IMPORT_MAX_DAYS = 31;
export const IMPORT_MAX_ITEMS = 50;
export const IMPORT_COMMIT_MAX = 50;

export const IMPORT_TARGET_VALUES = [
  "activity",
  "project",
  "certification",
  "ignore",
] as const;
export type ImportTarget = (typeof IMPORT_TARGET_VALUES)[number];

export const IMPORT_TARGET_LABELS: Record<ImportTarget, string> = {
  activity: "Aktivitas",
  project: "Funnel",
  certification: "Sertifikasi",
  ignore: "Abaikan",
};

const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, { error: "Tanggal harus YYYY-MM-DD." });

/** Body `POST /api/google-import/scan`. */
export const importScanSchema = z
  .object({
    from: isoDate,
    to: isoDate,
    sources: z
      .array(z.enum(["calendar", "gmail"]))
      .min(1, { error: "Pilih minimal satu sumber." })
      .max(2),
  })
  .refine((v) => v.from <= v.to, {
    path: ["to"],
    error: "Tanggal akhir harus setelah tanggal awal.",
  })
  .refine(
    (v) =>
      (Date.parse(`${v.to}T00:00:00Z`) - Date.parse(`${v.from}T00:00:00Z`)) /
        86_400_000 <
      IMPORT_MAX_DAYS,
    { path: ["to"], error: `Rentang maksimal ${IMPORT_MAX_DAYS} hari.` },
  );
export type ImportScanInput = z.output<typeof importScanSchema>;

/** Body `PUT /api/google-import/auto`: hanya untuk akun sendiri. */
export const importAutoSchema = z.strictObject({ enabled: z.boolean() });

/** Isian usulan per tujuan. Semua opsional; disempurnakan user sebelum simpan. */
export const importFieldsSchema = z.object({
  summary: z.string().trim().max(2000).default(""),
  date: isoDate.optional(),
  customer: z.string().trim().max(200).nullable().default(null),
  activity_type: z.string().trim().max(60).nullable().default(null),
  product: z.string().trim().max(80).nullable().default(null),
  funnel_status: z.enum(FUNNEL_STATUSES).nullable().default(null),
  deal_value: z.number().int().min(0).nullable().default(null),
  currency: z.enum(DEAL_CURRENCIES).nullable().default(null),
  cert_name: z.string().trim().max(200).nullable().default(null),
  cert_issuer: z.string().trim().max(100).nullable().default(null),
  cert_kind: z.enum(CERTIFICATION_KINDS).nullable().default(null),
  cert_status: z.enum(CERTIFICATION_STATUSES).nullable().default(null),
});
export type ImportFields = z.output<typeof importFieldsSchema>;

/** Body `PATCH /api/google-import/candidates/:id`: ganti tujuan/isian/korelasi. */
export const importCandidateUpdateSchema = z
  .object({
    version: z.number().int().optional(),
    rebase: z.boolean().optional(),
    change_closed: z.boolean().optional(),
    funnel_revision: z.number().int().optional(),
    target: z.enum(IMPORT_TARGET_VALUES).optional(),
    fields: importFieldsSchema.partial().optional(),
    /** ID project yang dikoreksi user, atau null = buat baru. */
    match_project_id: z.string().min(1).max(64).nullable().optional(),
  })
  .refine((v) => Object.values(v).some((x) => x !== undefined), {
    error: "Tidak ada perubahan yang dikirim.",
  });
export type ImportCandidateUpdate = z.output<
  typeof importCandidateUpdateSchema
>;

/** Body `POST /api/google-import/commit` dan `/skip`. */
export const importIdsSchema = z.object({
  confirmed: z.boolean().optional(),
  snapshots: z.record(z.string(), z.unknown()).optional(),
  distinct: z.record(z.string(), z.boolean()).optional(),
  versions: z.record(z.string(), z.number().int()).optional(),
  ids: z
    .array(z.string().min(1).max(64))
    .min(1, { error: "Pilih minimal satu baris." })
    .max(IMPORT_COMMIT_MAX, {
      error: `Maksimal ${IMPORT_COMMIT_MAX} baris sekali simpan.`,
    }),
});

/** Body `POST /api/google-import/ignore`: jangan sarankan sumber ini lagi. */
export const importIgnoreSchema = z.object({
  candidate_id: z.string().min(1).max(64),
  kind: z.enum(["sender", "title"]),
});
