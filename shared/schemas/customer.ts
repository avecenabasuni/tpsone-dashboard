// Schema zod customer, plus bagian yang dipakai bersama sales
// (`masterNameSchema`, pencarian, merge). Dipakai route dan UI. Agnostik
// runtime.
import { z } from "zod";
import { normalizeName } from "../normalize";

export const MASTER_NAME_MAX = 120;
/** Batas hasil pencarian combobox. */
export const SEARCH_LIMIT = 20;

/** Nama customer atau sales. Wajib menyisakan huruf/angka setelah dinormalisasi. */
export const masterNameSchema = z
  .string({ error: "Nama wajib diisi." })
  .trim()
  .min(1, { error: "Nama wajib diisi." })
  .max(MASTER_NAME_MAX, { error: `Nama maksimal ${MASTER_NAME_MAX} karakter.` })
  .refine((value) => normalizeName(value) !== "", {
    error: "Nama harus berisi huruf atau angka selain PT/Tbk.",
  });

export const masterIdSchema = (message: string) =>
  z
    .string({ error: message })
    .trim()
    .min(1, { error: message })
    .max(64, { error: message });

/** Query `GET /api/customers`. */
export const masterSearchQuerySchema = z.object({
  q: z.string().trim().max(200).default(""),
});

/** Body `POST /api/customers` (find-or-create) dan `PATCH /api/customers/:id` (rename). */
export const customerNameSchema = z.object({
  name: masterNameSchema,
});

/** Body `POST /api/customers/:id/merge` dan `/api/sales-people/:id/merge`. */
export const mergeSchema = z.object({
  into_id: masterIdSchema("Tujuan merge wajib dipilih."),
});

export type CustomerNameInput = z.output<typeof customerNameSchema>;
export type MergeInput = z.output<typeof mergeSchema>;
