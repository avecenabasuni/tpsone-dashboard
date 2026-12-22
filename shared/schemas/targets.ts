// Target penjualan per produk/principal (seluruh perusahaan) dan query insight
// dashboard. Agnostik runtime: dipakai route (validasi) dan UI.
import { z } from "zod";
import { TENANT_DIVISIONS } from "../tenant";
import { DEAL_CURRENCIES } from "./project";

export const TARGET_YEAR_MIN = 2020;
export const TARGET_YEAR_MAX = 2100;
/** Batas wajar satu target kuartal (Rp 1.000 triliun). */
export const TARGET_AMOUNT_MAX = 1_000_000_000_000_000;

const PLAIN_TEXT = /^[^\p{Cc}\p{Cf}\u2028\u2029]*$/u;

const yearSchema = z.coerce
  .number({ error: "Tahun harus angka." })
  .int({ error: "Tahun harus bilangan bulat." })
  .min(TARGET_YEAR_MIN, { error: `Tahun minimal ${TARGET_YEAR_MIN}.` })
  .max(TARGET_YEAR_MAX, { error: `Tahun maksimal ${TARGET_YEAR_MAX}.` });

const amountSchema = z
  .number({ error: "Target harus angka." })
  .int({ error: "Target harus bilangan bulat." })
  .min(0, { error: "Target tidak boleh negatif." })
  .max(TARGET_AMOUNT_MAX, { error: "Target terlalu besar." });

/** Body `PUT /api/targets`: buat atau ganti target satu produk/tahun/mata uang. */
export const targetUpsertSchema = z.object({
  product_name: z
    .string({ error: "Produk wajib diisi." })
    .trim()
    .min(1, { error: "Produk wajib diisi." })
    .max(80, { error: "Nama produk maksimal 80 karakter." })
    .regex(PLAIN_TEXT, {
      error: "Nama produk tidak boleh berisi karakter khusus.",
    }),
  year: yearSchema,
  currency: z.enum(DEAL_CURRENCIES, { error: "Mata uang harus IDR atau USD." }),
  q1: amountSchema,
  q2: amountSchema,
  q3: amountSchema,
  q4: amountSchema,
});
export type TargetUpsertInput = z.output<typeof targetUpsertSchema>;

const monthsSchema = z
  .array(amountSchema)
  .length(12, { error: "Isi 12 bulan, Januari sampai Desember." });

export const USD_IDR_MIN = 1_000;
export const USD_IDR_MAX = 1_000_000;
const rateSchema = z.number().int().min(USD_IDR_MIN).max(USD_IDR_MAX);

/** Kolom Hoshin Plan. Tidak dikirim = nilai lama dipertahankan, null = dikosongkan. */
const planShape = {
  product_name: targetUpsertSchema.shape.product_name,
  currency: targetUpsertSchema.shape.currency,
  /** Target per bulan, Januari sampai Desember. */
  months: monthsSchema.optional(),
  /** Realisasi per bulan dari laporan DQ (PO per brand). */
  actuals: monthsSchema.optional(),
  tier: z.number().int().min(1).max(3).nullish(),
  /** Bulan pertama tahun fiskal principal. */
  fy_start: z
    .string()
    .regex(/^\d{4}-(0[1-9]|1[0-2])$/, { error: "Pilih bulan awal FY." })
    .nullish(),
  principal_ytd: amountSchema.nullish(),
  previous_actual: amountSchema.nullish(),
  /** Kurs khusus brand ini, null = ikut kurs tahunan. */
  usd_idr_rate: rateSchema.nullish(),
  /** Nama lain brand ini di file principal atau katalog produk RADAR. */
  aliases: z.array(z.string().trim().max(80)).max(10).optional(),
};

/** Body `PUT /api/targets` (API Rust). Bentuk per kuartal di atas tetap diterima. */
export const targetSaveSchema = z.object({ ...planShape, year: yearSchema });
export type TargetSaveInput = z.output<typeof targetSaveSchema>;

/** Body `PUT /api/targets/rate`: kurs perencanaan satu tahun, null = hapus. */
export const targetRateSchema = z.object({
  year: yearSchema,
  usd_idr_rate: rateSchema.nullable(),
});

export const TARGET_IMPORT_MAX = 200;

/** Body `POST /api/targets/import`: semua baris tersimpan atau tidak sama sekali. */
export const targetImportSchema = z.object({
  year: yearSchema,
  usd_idr_rate: rateSchema.nullish(),
  rows: z.array(z.object(planShape)).min(1).max(TARGET_IMPORT_MAX),
});
export type TargetPlanRow = z.output<typeof targetImportSchema>["rows"][number];

/** Query `GET /api/targets`. */
export const targetListQuerySchema = z.object({ year: yearSchema });

/** Query `GET /api/reports/insights`. */
export const insightsQuerySchema = z.object({
  year: yearSchema,
  quarter: z.coerce
    .number({ error: "Kuartal harus angka." })
    .int()
    .min(1, { error: "Kuartal 1 sampai 4." })
    .max(4, { error: "Kuartal 1 sampai 4." }),
  /** Hanya tim terpilih dari divisi ini. */
  division: z.enum(TENANT_DIVISIONS).optional(),
});
export type InsightsQuery = z.output<typeof insightsQuerySchema>;

/** Query `GET /api/reports/commercial` dan `/technical`. `owner` = angka satu orang. */
export const dashboardReportQuerySchema = insightsQuerySchema.extend({
  owner: z.string().max(64).optional(),
});

/** Body `POST /api/targets/products`: buat produk brand yang belum ada di tim terpilih. */
export const productSyncSchema = z.object({
  year: yearSchema,
  tenant_ids: z.array(z.string().min(1).max(64)).min(1).max(100),
});
