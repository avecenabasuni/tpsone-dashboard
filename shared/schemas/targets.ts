// Target penjualan per produk/principal (seluruh perusahaan) dan query insight
// dashboard. Agnostik runtime: dipakai route (validasi) dan UI.
import { z } from "zod";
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
});
export type InsightsQuery = z.output<typeof insightsQuerySchema>;
