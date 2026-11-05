// Schema zod aktivitas dan evidence. Dipakai route (validasi di boundary) dan
// form UI. Agnostik runtime.
import { z } from "zod";
import { idParamSchema, isoDateSchema } from "./common";

/** Tipe aktivitas (requirements 7.1). Label tampilan ada di `ACTIVITY_TYPE_LABELS`. */
export const ACTIVITY_TYPES = [
  "meeting",
  "presentation",
  "demo",
  "poc",
  "email",
  "call",
  "other",
] as const;

export type ActivityType = (typeof ACTIVITY_TYPES)[number];

export const ACTIVITY_TYPE_LABELS: Record<ActivityType, string> = {
  meeting: "Meeting",
  presentation: "Presentation",
  demo: "Demo",
  poc: "POC",
  email: "Email",
  call: "Call",
  other: "Lainnya",
};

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

const projectIdSchema = z
  .string({ error: "Project tidak valid." })
  .trim()
  .min(1, { error: "Project tidak valid." })
  .max(64, { error: "Project tidak valid." });

const activityTypeSchema = z.enum(ACTIVITY_TYPES, {
  error: "Tipe aktivitas tidak dikenal.",
});

/**
 * Body `POST /api/activities`. `personnel_id` wajib untuk manager dan admin, dan
 * diabaikan untuk staff (service memakai actor). `project_id` boleh kosong.
 */
export const activityCreateSchema = z.object({
  personnel_id: z
    .string({ error: "Personnel tidak valid." })
    .trim()
    .min(1, { error: "Personnel tidak valid." })
    .max(64, { error: "Personnel tidak valid." })
    .optional(),
  project_id: projectIdSchema.nullish(),
  type: activityTypeSchema,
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
    project_id: projectIdSchema.nullish(),
    type: activityTypeSchema.optional(),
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
  tps: z.string().trim().max(64).optional(),
  type: activityTypeSchema.optional(),
  project: z.string().trim().max(64).optional(),
  from: isoDateSchema.optional(),
  to: isoDateSchema.optional(),
});

export type ActivityCreateInput = z.output<typeof activityCreateSchema>;
export type ActivityUpdateInput = z.output<typeof activityUpdateSchema>;
export type ActivityListQuery = z.output<typeof activityListQuerySchema>;
