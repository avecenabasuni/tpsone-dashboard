// Schema zod settings aplikasi (ambang aging). Agnostik runtime.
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

/** Body `PATCH /api/settings`. Minimal satu field dikirim. */
export const settingsUpdateSchema = z
  .object({
    stale_days: thresholdDays("Ambang project perlu diupdate").optional(),
    poc_warn_days: thresholdDays("Ambang POC").optional(),
  })
  .refine(
    (value) =>
      value.stale_days !== undefined || value.poc_warn_days !== undefined,
    { error: "Tidak ada perubahan yang dikirim." },
  );

export type SettingsUpdateInput = z.output<typeof settingsUpdateSchema>;
