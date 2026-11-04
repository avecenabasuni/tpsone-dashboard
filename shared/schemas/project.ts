// Schema zod project (funnel). Dipakai route (validasi di boundary) dan form
// UI. Agnostik runtime.
//
// Aturan yang bergantung pada DB (produk dipegang pemilik, pemilik staff
// aktif, customer dan sales ada) dicek di `worker/services/projects.ts`.
import { z } from "zod";
import { STAGE_KEYS } from "../stages";
import { isoDateSchema } from "./common";

export const PROJECT_PRODUCT_MESSAGE =
  "Project wajib memiliki minimal 1 produk.";
export const MAX_PROJECT_PRODUCTS = 20;
export const NOTES_MAX = 5000;
/** Ukuran halaman default dan maksimal untuk `GET /api/projects`. */
export const PROJECT_PAGE_SIZE = 50;
export const PROJECT_PAGE_SIZE_MAX = 100;

export const POC_END_MESSAGE =
  "Tanggal akhir POC tidak boleh lebih awal dari tanggal mulai POC.";

/**
 * Aturan POC: jika mulai dan akhir sama-sama ada, akhir tidak boleh lebih awal
 * dari mulai. Tanggal `YYYY-MM-DD` bisa dibandingkan sebagai string.
 */
export function isPocRangeValid(
  pocStart: string | null | undefined,
  pocEnd: string | null | undefined,
): boolean {
  if (!pocStart || !pocEnd) {
    return true;
  }
  return pocEnd >= pocStart;
}

/** Pesan error POC dipasang di field `poc_end`. */
const pocEndRule = { path: ["poc_end"], error: POC_END_MESSAGE };

export const PRIORITIES = ["high", "medium", "low"] as const;
export type Priority = (typeof PRIORITIES)[number];
export const PRIORITY_LABELS: Record<Priority, string> = {
  high: "High",
  medium: "Medium",
  low: "Low",
};

export const POC_DECISIONS = ["pending", "approved", "rejected"] as const;
export type PocDecision = (typeof POC_DECISIONS)[number];
export const POC_DECISION_LABELS: Record<PocDecision, string> = {
  pending: "Pending",
  approved: "Approved",
  rejected: "Rejected",
};

const idSchema = (message: string) =>
  z
    .string({ error: message })
    .trim()
    .min(1, { error: message })
    .max(64, { error: message });

const productIdsSchema = z
  .array(z.string().min(1, { error: "ID produk tidak valid." }), {
    error: PROJECT_PRODUCT_MESSAGE,
  })
  .min(1, { error: PROJECT_PRODUCT_MESSAGE })
  .max(MAX_PROJECT_PRODUCTS, {
    error: `Maksimal ${MAX_PROJECT_PRODUCTS} produk per project.`,
  })
  .transform((ids) => [...new Set(ids)]);

const bantSchema = z.union([z.literal(0), z.literal(25)], {
  error: "Nilai BANT harus 0 atau 25.",
});

const dealValueSchema = z
  .number({ error: "Deal value harus berupa angka." })
  .int({ error: "Deal value harus bilangan bulat rupiah." })
  .min(0, { error: "Deal value tidak boleh negatif." })
  .max(Number.MAX_SAFE_INTEGER, { error: "Deal value terlalu besar." });

/** Catatan opsional. String kosong disimpan sebagai null. */
const notesSchema = z
  .string({ error: "Catatan harus berupa teks." })
  .trim()
  .max(NOTES_MAX, { error: `Catatan maksimal ${NOTES_MAX} karakter.` })
  .transform((value) => (value === "" ? null : value));

/** Field yang sama untuk create dan update, tanpa default. */
const projectFields = {
  customer_id: idSchema("Customer wajib dipilih."),
  /** Diabaikan untuk staff (pemilik = dirinya). Wajib untuk manager dan admin. */
  owner_id: idSchema("Pemilik tidak valid."),
  product_ids: productIdsSchema,
  sales_person_id: idSchema("Sales tidak valid.").nullable(),
  /** Jika tidak dikirim, diisi dari divisi sales. */
  sales_division_id: idSchema("Divisi tidak valid.").nullable(),
  deal_value_idr: dealValueSchema,
  bant_budget: bantSchema,
  bant_authority: bantSchema,
  bant_need: bantSchema,
  bant_timeline: bantSchema,
  priority: z
    .enum(PRIORITIES, { error: "Priority harus high, medium, atau low." })
    .nullable(),
  poc_decision: z
    .enum(POC_DECISIONS, {
      error: "POC decision harus pending, approved, atau rejected.",
    })
    .nullable(),
  poc_start: isoDateSchema.nullable(),
  poc_end: isoDateSchema.nullable(),
  notes: notesSchema.nullable(),
};

/** Body `POST /api/projects`. */
export const projectCreateSchema = z
  .object({
    customer_id: projectFields.customer_id,
    owner_id: projectFields.owner_id.optional(),
    product_ids: projectFields.product_ids,
    sales_person_id: projectFields.sales_person_id.optional(),
    sales_division_id: projectFields.sales_division_id.optional(),
    deal_value_idr: projectFields.deal_value_idr.default(0),
    bant_budget: projectFields.bant_budget.default(0),
    bant_authority: projectFields.bant_authority.default(0),
    bant_need: projectFields.bant_need.default(0),
    bant_timeline: projectFields.bant_timeline.default(0),
    priority: projectFields.priority.optional(),
    poc_decision: projectFields.poc_decision.optional(),
    poc_start: projectFields.poc_start.optional(),
    poc_end: projectFields.poc_end.optional(),
    notes: projectFields.notes.optional(),
  })
  .refine(
    (value) => isPocRangeValid(value.poc_start, value.poc_end),
    pocEndRule,
  );

/** Body `PATCH /api/projects/:id`. Semua field opsional, minimal satu dikirim. */
export const projectUpdateSchema = z
  .object({
    customer_id: projectFields.customer_id.optional(),
    owner_id: projectFields.owner_id.optional(),
    product_ids: projectFields.product_ids.optional(),
    sales_person_id: projectFields.sales_person_id.optional(),
    sales_division_id: projectFields.sales_division_id.optional(),
    deal_value_idr: projectFields.deal_value_idr.optional(),
    bant_budget: projectFields.bant_budget.optional(),
    bant_authority: projectFields.bant_authority.optional(),
    bant_need: projectFields.bant_need.optional(),
    bant_timeline: projectFields.bant_timeline.optional(),
    priority: projectFields.priority.optional(),
    poc_decision: projectFields.poc_decision.optional(),
    poc_start: projectFields.poc_start.optional(),
    poc_end: projectFields.poc_end.optional(),
    notes: projectFields.notes.optional(),
  })
  .refine((value) => Object.values(value).some((v) => v !== undefined), {
    error: "Tidak ada perubahan yang dikirim.",
  })
  // Jika hanya salah satu yang dikirim, service membandingkan dengan nilai
  // yang tersimpan (lihat `updateProject`).
  .refine(
    (value) => isPocRangeValid(value.poc_start, value.poc_end),
    pocEndRule,
  );

export const PROJECT_SORTS = [
  "updated_desc",
  "created_desc",
  "customer_asc",
  "deal_value_desc",
  // Days Since Update terbesar dulu, yaitu Last Update paling lama.
  "stale_desc",
] as const;
export type ProjectSort = (typeof PROJECT_SORTS)[number];

export const PROJECT_STATUSES = ["open", "closed", "needs_update"] as const;
export type ProjectStatus = (typeof PROJECT_STATUSES)[number];

/** Query `GET /api/projects`. */
export const projectListQuerySchema = z.object({
  tps: idSchema("Filter TPS tidak valid.").optional(),
  product: idSchema("Filter produk tidak valid.").optional(),
  division: idSchema("Filter divisi tidak valid.").optional(),
  status: z
    .enum(PROJECT_STATUSES, {
      error: "status harus open, closed, atau needs_update.",
    })
    .optional(),
  /** Filter berdasarkan `current_stage`. */
  stage: z.enum(STAGE_KEYS, { error: "Stage tidak dikenal." }).optional(),
  q: z
    .string()
    .trim()
    .max(200, { error: "Pencarian maksimal 200 karakter." })
    .optional(),
  sort: z
    .enum(PROJECT_SORTS, { error: "Sort tidak dikenal." })
    .default("updated_desc"),
  page: z.coerce
    .number({ error: "page harus angka." })
    .int({ error: "page harus bilangan bulat." })
    .min(1, { error: "page minimal 1." })
    .default(1),
  page_size: z.coerce
    .number({ error: "page_size harus angka." })
    .int({ error: "page_size harus bilangan bulat." })
    .min(1, { error: "page_size minimal 1." })
    .max(PROJECT_PAGE_SIZE_MAX, {
      error: `page_size maksimal ${PROJECT_PAGE_SIZE_MAX}.`,
    })
    .default(PROJECT_PAGE_SIZE),
});

export type ProjectCreateInput = z.output<typeof projectCreateSchema>;
export type ProjectUpdateInput = z.output<typeof projectUpdateSchema>;
export type ProjectListQuery = z.output<typeof projectListQuerySchema>;
