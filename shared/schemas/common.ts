// Schema zod bersama untuk bagian request yang berulang. Agnostik runtime.
import { z } from "zod";
import { isIsoDate } from "../dates";

/** Pencarian teks bebas dan batas hasil untuk pratinjau Ctrl+K. */
export const listSearchFields = {
  q: z.string().trim().max(200).optional(),
  limit: z
    .string()
    .regex(/^\d+$/)
    .transform(Number)
    .pipe(z.int().min(1).max(200))
    .optional(),
};

/** Parameter path `:id`. Nilainya berupa UUID atau ID seed yang mudah dibaca. */
export const idParamSchema = z.object({
  id: z
    .string({ error: "ID tidak valid." })
    .trim()
    .min(1, { error: "ID tidak valid." })
    .max(64, { error: "ID tidak valid." }),
});

/**
 * Tanggal bisnis `YYYY-MM-DD` yang ada di kalender. Tanggal masa depan dicek
 * di service, karena bergantung pada `ctx.now`.
 */
export const isoDateSchema = z
  .string({ error: "Tanggal tidak valid." })
  .refine(isIsoDate, { error: "Tanggal harus berformat YYYY-MM-DD." })
  .refine(
    (value) => {
      // Tolak tanggal yang tidak ada di kalender, contoh 2026-02-31.
      const parsed = Date.parse(`${value}T00:00:00Z`);
      return (
        !Number.isNaN(parsed) &&
        new Date(parsed).toISOString().slice(0, 10) === value
      );
    },
    { error: "Tanggal tidak valid." },
  );
