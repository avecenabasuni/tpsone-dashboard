// Schema zod settings aplikasi (ambang aging dan AI). Agnostik runtime.
import { z } from "zod";

/** Batas nilai ambang dalam hari. */
export const THRESHOLD_DAYS_MIN = 1;
export const THRESHOLD_DAYS_MAX = 365;

const thresholdDays = (label: string) =>
  z
    .number({ error: `${label} harus berupa angka.` })
    .int({ error: `${label} harus bilangan bulat.` })
    .min(THRESHOLD_DAYS_MIN, {
      error: `${label} minimal ${THRESHOLD_DAYS_MIN} hari.`,
    })
    .max(THRESHOLD_DAYS_MAX, {
      error: `${label} maksimal ${THRESHOLD_DAYS_MAX} hari.`,
    });

/** Batas pesan AI per orang per hari. */
export const AI_DAILY_LIMIT_MIN = 1;
export const AI_DAILY_LIMIT_MAX = 1000;
export const AI_DAILY_LIMIT_DEFAULT = 50;

/** Kurs acuan rupiah per 1 USD untuk tooltip deal value (migrasi 0015). */
export const USD_IDR_RATE_MIN = 1_000;
export const USD_IDR_RATE_MAX = 100_000;
export const USD_IDR_RATE_DEFAULT = 16_500;

/** Body `PATCH /api/settings`. Minimal satu field dikirim. */
export const settingsUpdateSchema = z
  .object({
    stale_days: thresholdDays("Ambang project perlu diupdate").optional(),
    poc_warn_days: thresholdDays("Ambang POC").optional(),
    usd_idr_rate: z
      .number({ error: "Kurs harus berupa angka." })
      .int({ error: "Kurs harus bilangan bulat rupiah." })
      .min(USD_IDR_RATE_MIN, {
        error: `Kurs minimal Rp${USD_IDR_RATE_MIN.toLocaleString("id-ID")}.`,
      })
      .max(USD_IDR_RATE_MAX, {
        error: `Kurs maksimal Rp${USD_IDR_RATE_MAX.toLocaleString("id-ID")}.`,
      })
      .optional(),
    /** ID model OpenRouter, contoh `anthropic/claude-sonnet-4.5`. Null = belum dipilih. */
    ai_model: z
      .string({ error: "Model AI harus berupa teks." })
      .trim()
      .min(1, { error: "Model AI tidak boleh kosong." })
      .max(200, { error: "Model AI terlalu panjang." })
      .nullable()
      .optional(),
    ai_daily_limit: z
      .number({ error: "Batas harian AI harus berupa angka." })
      .int({ error: "Batas harian AI harus bilangan bulat." })
      .min(AI_DAILY_LIMIT_MIN, {
        error: `Batas harian AI minimal ${AI_DAILY_LIMIT_MIN}.`,
      })
      .max(AI_DAILY_LIMIT_MAX, {
        error: `Batas harian AI maksimal ${AI_DAILY_LIMIT_MAX}.`,
      })
      .optional(),
    ai_zdr_only: z
      .boolean({ error: "ZDR harus berupa true atau false." })
      .optional(),
  })
  .refine((value) => Object.values(value).some((v) => v !== undefined), {
    error: "Tidak ada perubahan yang dikirim.",
  });

export type SettingsUpdateInput = z.output<typeof settingsUpdateSchema>;
