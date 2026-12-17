// Tampilan tersimpan (filter, kolom, mode) dan bulk edit Funnel.
import { z } from "zod";
import {
  DEAL_REG_MAX,
  DEAL_TYPES,
  DISTRIBUTOR_MAX,
  TARGET_CLOSE_PATTERN,
} from "../deal-fields";
import { FUNNEL_STATUSES } from "../funnel-status";

export const SAVED_VIEW_PAGES = ["funnel"] as const;
export const MAX_SAVED_VIEWS = 20;
export const BULK_MAX = 100;

const PLAIN_TEXT = /^[^\p{Cc}\p{Cf}\u2028\u2029]*$/u;

/** Isi tampilan Funnel: parameter URL (filter/sort), kolom tersembunyi, mode. */
export const funnelViewStateSchema = z.object({
  search: z
    .record(z.string().max(40), z.union([z.string().max(200), z.number()]))
    .default({}),
  hidden_columns: z.array(z.string().max(40)).max(60).default([]),
  mode: z.enum(["table", "kanban"]).default("table"),
});
export type FunnelViewState = z.output<typeof funnelViewStateSchema>;

export const savedViewCreateSchema = z.object({
  page: z.enum(SAVED_VIEW_PAGES),
  name: z
    .string({ error: "Nama tampilan wajib diisi." })
    .trim()
    .min(1, { error: "Nama tampilan wajib diisi." })
    .max(60, { error: "Nama tampilan maksimal 60 karakter." })
    .regex(PLAIN_TEXT, { error: "Nama tidak boleh berisi karakter khusus." }),
  state: funnelViewStateSchema,
});
export type SavedViewCreateInput = z.output<typeof savedViewCreateSchema>;

export const savedViewUpdateSchema = savedViewCreateSchema
  .omit({ page: true })
  .partial()
  .refine((v) => v.name !== undefined || v.state !== undefined, {
    error: "Tidak ada perubahan yang dikirim.",
  });
export type SavedViewUpdateInput = z.output<typeof savedViewUpdateSchema>;

export const savedViewListQuerySchema = z.object({
  page: z.enum(SAVED_VIEW_PAGES),
});

/** Body `POST /api/projects/bulk`: ubah beberapa deal sekaligus. */
export const projectBulkUpdateSchema = z.object({
  ids: z
    .array(z.string().min(1).max(64))
    .min(1, { error: "Pilih minimal satu deal." })
    .max(BULK_MAX, { error: `Maksimal ${BULK_MAX} deal sekali ubah.` })
    .refine((ids) => new Set(ids).size === ids.length, {
      error: "Deal tidak boleh dobel.",
    }),
  patch: z
    .object({
      funnel_status: z.enum(FUNNEL_STATUSES).optional(),
      deal_type: z.enum(DEAL_TYPES).nullable().optional(),
      target_close_month: z
        .string()
        .regex(TARGET_CLOSE_PATTERN, { error: "Target close harus YYYY-MM." })
        .nullable()
        .optional(),
      distributor: z
        .string()
        .trim()
        .max(DISTRIBUTOR_MAX)
        .transform((v) => (v === "" ? null : v))
        .nullable()
        .optional(),
      deal_reg: z
        .string()
        .trim()
        .max(DEAL_REG_MAX)
        .transform((v) => (v === "" ? null : v))
        .nullable()
        .optional(),
    })
    .refine((p) => Object.values(p).some((v) => v !== undefined), {
      error: "Pilih minimal satu kolom yang diubah.",
    }),
});
export type ProjectBulkUpdateInput = z.output<typeof projectBulkUpdateSchema>;
