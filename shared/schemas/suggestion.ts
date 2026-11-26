// Schema zod kotak saran (Task 13.6). Dipakai route (validasi di boundary) dan
// form UI. Agnostik runtime.
import { z } from "zod";
import { CHANGELOG_VERSIONS } from "../changelog";

export const SUGGESTION_STATUSES = [
  "new",
  "in_review",
  "implemented",
  "rejected",
] as const;

export type SuggestionStatus = (typeof SUGGESTION_STATUSES)[number];

export const SUGGESTION_STATUS_LABELS: Record<SuggestionStatus, string> = {
  new: "Baru",
  in_review: "Ditinjau",
  implemented: "Diterapkan",
  rejected: "Ditolak",
};

export const SUGGESTION_TITLE_MAX = 120;
export const SUGGESTION_BODY_MAX = 2000;
/** Jumlah maksimum saran yang dikembalikan `GET /api/suggestions`. */
export const SUGGESTION_LIST_LIMIT = 200;

const statusSchema = z.enum(SUGGESTION_STATUSES, {
  error: "Status saran tidak dikenal.",
});

/** Body `POST /api/suggestions`. */
export const suggestionCreateSchema = z.object({
  title: z
    .string({ error: "Judul wajib diisi." })
    .trim()
    .min(1, { error: "Judul wajib diisi." })
    .max(SUGGESTION_TITLE_MAX, {
      error: `Judul maksimal ${SUGGESTION_TITLE_MAX} karakter.`,
    }),
  body: z
    .string({ error: "Isi saran wajib diisi." })
    .trim()
    .min(1, { error: "Isi saran wajib diisi." })
    .max(SUGGESTION_BODY_MAX, {
      error: `Isi saran maksimal ${SUGGESTION_BODY_MAX} karakter.`,
    }),
});

/** Body `PATCH /api/suggestions/:id`. Admin mengubah status; status `implemented` wajib menyertakan versi. */
export const suggestionStatusUpdateSchema = z
  .object({
    status: statusSchema,
    implemented_version: z
      .string()
      .refine((v) => CHANGELOG_VERSIONS.includes(v), {
        error: "Versi tidak dikenal.",
      })
      .optional(),
  })
  .refine(
    (v) => v.status !== "implemented" || v.implemented_version !== undefined,
    {
      error: "Pilih versi tempat saran diterapkan.",
      path: ["implemented_version"],
    },
  );

/** Query `GET /api/suggestions`. Tanpa `status` berarti semua status. */
export const suggestionListQuerySchema = z.object({
  status: statusSchema.optional(),
});

export type SuggestionCreateInput = z.output<typeof suggestionCreateSchema>;
export type SuggestionStatusUpdateInput = z.output<
  typeof suggestionStatusUpdateSchema
>;
export type SuggestionListQuery = z.output<typeof suggestionListQuerySchema>;
