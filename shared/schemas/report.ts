// Schema zod query laporan (`GET /api/reports/summary`). Agnostik runtime.
import { z } from "zod";

/** Bulan `YYYY-MM` atau `ALL` (tanpa batas bulan). */
export const REPORT_MONTH_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/;

export const reportSummaryQuerySchema = z.object({
  month: z
    .string()
    .trim()
    .default("ALL")
    .refine((value) => value === "ALL" || REPORT_MONTH_PATTERN.test(value), {
      error: "month harus ALL atau YYYY-MM.",
    }),
  tps: z
    .string()
    .trim()
    .min(1, { error: "Filter TPS tidak valid." })
    .max(64, { error: "Filter TPS tidak valid." })
    .optional(),
});

export type ReportSummaryQuery = z.output<typeof reportSummaryQuerySchema>;
