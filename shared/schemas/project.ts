// Schema zod project (funnel). Dipakai route (validasi di boundary) dan form
// UI. Agnostik runtime.
//
// Aturan yang bergantung pada DB (produk dipegang pemilik, pemilik staff
// aktif, customer dan sales ada) dicek di `worker/services/projects.ts`.

import { z } from "zod";
import {
  DEAL_REG_MAX,
  DEAL_TYPES,
  DISTRIBUTOR_MAX,
  TARGET_CLOSE_PATTERN,
} from "../deal-fields";
import { FUNNEL_STATUSES } from "../funnel-status";
import { STAGE_KEYS } from "../stages";
import { TENANT_DIVISIONS } from "../tenant";
import { isoDateSchema } from "./common";

export const PROJECT_PRODUCT_MESSAGE =
  "Project wajib memiliki minimal 1 produk.";
export const MAX_PROJECT_PRODUCTS = 20;
export const NOTES_MAX = 5000;
export const PROJECT_NAME_MAX = 200;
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

/** Jumlah stage maksimal yang bisa dicentang untuk satu project. */
export const MAX_PROJECT_STAGES = 8;
export const CLOSE_PAIR_MESSAGE =
  "Pilih salah satu: Close Won atau Close Lost.";

/** Pesan dan field untuk pasangan stage penutup yang saling eksklusif. */
const closePairRule = { path: ["stage_keys"], error: CLOSE_PAIR_MESSAGE };

/** Daftar stage yang dicentang di form project. Duplikat dibuang. */
const stageKeysSchema = z
  .array(z.enum(STAGE_KEYS, { error: "Stage tidak dikenal." }), {
    error: "stage_keys harus berupa daftar stage.",
  })
  .max(MAX_PROJECT_STAGES, {
    error: `Maksimal ${MAX_PROJECT_STAGES} stage per project.`,
  })
  .transform((keys) => [...new Set(keys)]);

/** Close Won dan Close Lost tidak boleh dicentang bersamaan. */
function hasBothCloseStages(value: {
  stage_keys?: readonly string[] | undefined;
}): boolean {
  const keys = value.stage_keys ?? [];
  return keys.includes("close_won") && keys.includes("close_lost");
}

export const PRIORITIES = ["high", "medium", "low"] as const;
export type Priority = (typeof PRIORITIES)[number];
export const PRIORITY_LABELS: Record<Priority, string> = {
  high: "High",
  medium: "Medium",
  low: "Low",
};

/** POC Decision dihitung dari Total Score BANT (`bantPocDecision`), tidak diisi manual. */
export const POC_DECISIONS = ["approve", "review", "reject"] as const;
export type PocDecision = (typeof POC_DECISIONS)[number];
export const POC_DECISION_LABELS: Record<PocDecision, string> = {
  approve: "Approve",
  review: "Review",
  reject: "Reject",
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
  .int({ error: "Deal value harus bilangan bulat." })
  .min(0, { error: "Deal value tidak boleh negatif." })
  .max(Number.MAX_SAFE_INTEGER, { error: "Deal value terlalu besar." });

/** Mata uang deal value. Disimpan apa adanya, tidak dikonversi. */
export const DEAL_CURRENCIES = ["IDR", "USD"] as const;
export type DealCurrency = (typeof DEAL_CURRENCIES)[number];

/** Hasil POC. Kosong (`null`) berarti belum ada hasil. */
export const POC_RESULTS = ["success", "failed"] as const;
export type PocResult = (typeof POC_RESULTS)[number];

export const POC_RESULT_LABELS: Record<PocResult, string> = {
  success: "Success",
  failed: "Failed",
};

const dealCurrencySchema = z.enum(DEAL_CURRENCIES, {
  error: "Mata uang harus IDR atau USD.",
});

const pocResultSchema = z.enum(POC_RESULTS, {
  error: "Status POC harus success atau failed.",
});

/** Catatan opsional. String kosong disimpan sebagai null. */
const notesSchema = z
  .string({ error: "Catatan harus berupa teks." })
  .trim()
  .max(NOTES_MAX, { error: `Catatan maksimal ${NOTES_MAX} karakter.` })
  .transform((value) => (value === "" ? null : value));

/** Teks opsional pendek. String kosong disimpan sebagai null. */
function optionalTextSchema(label: string, max: number) {
  return z
    .string({ error: `${label} harus berupa teks.` })
    .trim()
    .max(max, { error: `${label} maksimal ${max} karakter.` })
    .transform((value) => (value === "" ? null : value));
}

const dealTypeSchema = z.enum(DEAL_TYPES, {
  error: "Jenis deal harus New atau Renewal.",
});

const targetCloseSchema = z
  .string({ error: "Target close harus berupa bulan." })
  .regex(TARGET_CLOSE_PATTERN, {
    error: "Target close harus berformat YYYY-MM.",
  });

/** Field yang sama untuk create dan update, tanpa default. */
const projectFields = {
  project_name: optionalTextSchema("Nama project", PROJECT_NAME_MAX).nullable(),
  customer_id: idSchema("Customer wajib dipilih."),
  /** Diabaikan untuk staff (pemilik = dirinya). Wajib untuk manager dan admin. */
  owner_id: idSchema("Pemilik tidak valid."),
  product_ids: productIdsSchema,
  /** Wajib saat create dan tidak boleh `null` saat update. */
  sales_person_id: idSchema("Sales wajib dipilih."),
  /** Jika tidak dikirim, diisi dari divisi sales. */
  sales_division_id: idSchema("Divisi tidak valid.").nullable(),
  deal_value: dealValueSchema,
  deal_currency: dealCurrencySchema,
  bant_budget: bantSchema,
  bant_authority: bantSchema,
  bant_need: bantSchema,
  bant_timeline: bantSchema,
  poc_start: isoDateSchema.nullable(),
  poc_end: isoDateSchema.nullable(),
  poc_result: pocResultSchema.nullable(),
  notes: notesSchema.nullable(),
  deal_type: dealTypeSchema.nullable(),
  target_close_month: targetCloseSchema.nullable(),
  distributor: optionalTextSchema("Distributor", DISTRIBUTOR_MAX).nullable(),
  deal_reg: optionalTextSchema("Deal reg", DEAL_REG_MAX).nullable(),
  /** Hari terakhir lisensi customer. */
  license_end: isoDateSchema.nullable(),
};

const funnelStatusSchema = z.enum(FUNNEL_STATUSES, {
  error: "Status funnel tidak dikenal.",
});

/**
 * Pasangan deal saat create: `auto` (default) bergabung ke satu-satunya deal
 * yang cocok di divisi lain, `none` menolak bila ada kandidat,
 * `new` selalu membuat deal terpisah, atau ID
 * project kandidat yang dipilih pengguna.
 */
const linkSchema = z.union([
  z.literal("auto"),
  z.literal("new"),
  idSchema("Deal pasangan tidak valid."),
]);

/** Kode di `fields.link` pada 409 saat kandidat pasangan lebih dari satu. */
export const LINK_REQUIRED = "link_required";

const partnerSchema = z.object({
  tenant_id: idSchema("Tim pasangan tidak valid."),
  owner_id: idSchema("PIC pasangan tidak valid."),
});

/** Body `POST /api/projects`. */
export const projectCreateSchema = z
  .object({
    partner: partnerSchema.optional(),
    /** Deal Close Won yang dilanjutkan project ini. */
    renewal_of: idSchema("Deal asal tidak valid.").optional(),
    /**
     * Tenant project baru. Wajib jika Pilihan_Tenant berisi lebih dari satu
     * Tenant, dan harus salah satu Tenant itu (dicek di service).
     */
    tenant_id: idSchema("Tim tidak valid.").optional(),
    project_name: projectFields.project_name.optional(),
    customer_id: projectFields.customer_id,
    owner_id: projectFields.owner_id.optional(),
    product_ids: projectFields.product_ids,
    /**
     * Wajib saat project baru benar-benar dibuat (dicek di service). Boleh
     * kosong bila project ini bergabung ke deal yang sudah ada.
     */
    sales_person_id: z
      .union([z.literal(""), projectFields.sales_person_id])
      .optional(),
    sales_division_id: projectFields.sales_division_id.optional(),
    deal_value: projectFields.deal_value.default(0),
    deal_currency: projectFields.deal_currency.default("IDR"),
    bant_budget: projectFields.bant_budget.default(0),
    bant_authority: projectFields.bant_authority.default(0),
    bant_need: projectFields.bant_need.default(0),
    bant_timeline: projectFields.bant_timeline.default(0),
    poc_start: projectFields.poc_start.optional(),
    poc_end: projectFields.poc_end.optional(),
    poc_result: projectFields.poc_result.optional(),
    notes: projectFields.notes.optional(),
    deal_type: projectFields.deal_type.optional(),
    target_close_month: projectFields.target_close_month.optional(),
    distributor: projectFields.distributor.optional(),
    deal_reg: projectFields.deal_reg.optional(),
    license_end: projectFields.license_end.optional(),
    /** Stage yang dicentang. Kosong jika tidak dikirim. */
    stage_keys: stageKeysSchema.default([]),
    /** Status funnel awal. Tanpa nilai: diturunkan dari stage. */
    funnel_status: funnelStatusSchema.optional(),
    link: linkSchema.default("auto"),
  })
  .refine(
    (value) => isPocRangeValid(value.poc_start, value.poc_end),
    pocEndRule,
  )
  .refine((value) => !hasBothCloseStages(value), closePairRule);

/** Body `PATCH /api/projects/:id`. Semua field opsional, minimal satu dikirim. */
export const projectUpdateSchema = z
  .object({
    partner: partnerSchema.optional(),
    project_name: projectFields.project_name.optional(),
    customer_id: projectFields.customer_id.optional(),
    owner_id: projectFields.owner_id.optional(),
    product_ids: projectFields.product_ids.optional(),
    sales_person_id: projectFields.sales_person_id.optional(),
    sales_division_id: projectFields.sales_division_id.optional(),
    deal_value: projectFields.deal_value.optional(),
    deal_currency: projectFields.deal_currency.optional(),
    bant_budget: projectFields.bant_budget.optional(),
    bant_authority: projectFields.bant_authority.optional(),
    bant_need: projectFields.bant_need.optional(),
    bant_timeline: projectFields.bant_timeline.optional(),
    poc_start: projectFields.poc_start.optional(),
    poc_end: projectFields.poc_end.optional(),
    poc_result: projectFields.poc_result.optional(),
    notes: projectFields.notes.optional(),
    deal_type: projectFields.deal_type.optional(),
    target_close_month: projectFields.target_close_month.optional(),
    distributor: projectFields.distributor.optional(),
    deal_reg: projectFields.deal_reg.optional(),
    license_end: projectFields.license_end.optional(),
    /** Daftar stage pengganti. `[]` menghapus semua stage. */
    stage_keys: stageKeysSchema.optional(),
    /**
     * Status funnel bersama. Hanya berlaku bila berbeda dari yang tersimpan;
     * Won/Lost menambah stage penutup, status lain menghapusnya.
     */
    funnel_status: funnelStatusSchema.optional(),
  })
  .refine((value) => Object.values(value).some((v) => v !== undefined), {
    error: "Tidak ada perubahan yang dikirim.",
  })
  // Jika hanya salah satu yang dikirim, service membandingkan dengan nilai
  // yang tersimpan (lihat `updateProject`).
  .refine(
    (value) => isPocRangeValid(value.poc_start, value.poc_end),
    pocEndRule,
  )
  .refine((value) => !hasBothCloseStages(value), closePairRule);

export const PROJECT_SORTS = [
  "updated_desc",
  "created_desc",
  "customer_asc",
  "deal_value_idr_desc",
  "deal_value_usd_desc",
  // Days Since Update terbesar dulu, yaitu Last Update paling lama.
  "stale_desc",
] as const;
export type ProjectSort = (typeof PROJECT_SORTS)[number];

export const PROJECT_STATUSES = ["open", "closed", "needs_update"] as const;
export type ProjectStatus = (typeof PROJECT_STATUSES)[number];

/** Deal yang perlu ditindaklanjuti. */
export const PROJECT_FOCUSES = [
  "overdue",
  "no_deal_reg",
  "license",
  "poc",
  "no_value",
  "no_target_close",
  "no_deal_type",
  "no_distributor",
] as const;
export type ProjectFocus = (typeof PROJECT_FOCUSES)[number];
export const PROJECT_FOCUS_LABELS: Record<ProjectFocus, string> = {
  overdue: "Lewat Target Close",
  no_deal_reg: "Belum Ada Deal Reg",
  license: "Lisensi Segera Berakhir",
  poc: "POC Perlu Perhatian",
  no_value: "Nilai Belum Diisi",
  no_target_close: "Target Close Belum Diisi",
  no_deal_type: "Jenis Deal Belum Diisi",
  no_distributor: "Distributor Belum Diisi",
};

/** Query `GET /api/projects`. */
export const projectListQuerySchema = z.object({
  tps: idSchema("Filter pemilik tidak valid.").optional(),
  tps_owner: idSchema("Filter TPS tidak valid.").optional(),
  ps_owner: idSchema("Filter PS tidak valid.").optional(),
  product: idSchema("Filter produk tidak valid.").optional(),
  division: idSchema("Filter divisi tidak valid.").optional(),
  status: z
    .enum(PROJECT_STATUSES, {
      error: "status harus open, closed, atau needs_update.",
    })
    .optional(),
  /** Filter berdasarkan `current_stage`. */
  stage: z.enum(STAGE_KEYS, { error: "Stage tidak dikenal." }).optional(),
  funnel_status: funnelStatusSchema.optional(),
  deal_type: dealTypeSchema.optional(),
  /** Kuartal target close, mis. `2026-Q4`. */
  target_quarter: z
    .string()
    .regex(/^\d{4}-Q[1-4]$/, { error: "Kuartal harus berformat YYYY-Qn." })
    .optional(),
  /** Kuartal deal menjadi Close Won, Close Lost, atau Dropped. */
  closed_quarter: z
    .string()
    .regex(/^\d{4}-Q[1-4]$/, { error: "Kuartal harus berformat YYYY-Qn." })
    .optional(),
  /** Deal yang diikuti tim divisi ini. */
  team: z.enum(TENANT_DIVISIONS, { error: "Divisi tidak dikenal." }).optional(),
  focus: z.enum(PROJECT_FOCUSES, { error: "Filter tidak dikenal." }).optional(),
  /** `1` = hanya deal bersama (diikuti lebih dari satu divisi). */
  shared: z.literal("1", { error: "shared hanya boleh 1." }).optional(),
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

/** Query `GET /api/projects/link-candidates`: deal yang cocok di divisi lain. */
export const linkCandidatesQuerySchema = z.object({
  owner_id: projectFields.owner_id.optional(),
  tenant_id: idSchema("Tim tidak valid.").optional(),
  customer_id: projectFields.customer_id,
  /** ID produk dipisah koma. */
  product_ids: z
    .string({ error: PROJECT_PRODUCT_MESSAGE })
    .transform((value) =>
      [...new Set(value.split(",").map((id) => id.trim()))].filter(Boolean),
    )
    .pipe(productIdsSchema),
});
export type LinkCandidatesQuery = z.infer<typeof linkCandidatesQuerySchema>;
export const partnerOptionsQuerySchema = linkCandidatesQuerySchema
  .omit({ customer_id: true })
  .extend({ owner_id: projectFields.owner_id });

/** Body `PUT /api/projects/:id/suggestions/:kind`: tolak saran, atau tampilkan lagi. */
export const suggestionDecisionSchema = z.object({ dismissed: z.boolean() });

/** Body `POST /api/projects/:id/leave`: divisi yang melepas deal bersama. */
export const projectLeaveSchema = z.object({
  tenant_id: idSchema("Tim tidak valid."),
});
export type ProjectLeaveInput = z.infer<typeof projectLeaveSchema>;
