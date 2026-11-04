// Schema zod divisi penjualan. Dipakai route (validasi di boundary) dan UI
// (form). Agnostik runtime: tanpa DOM dan tanpa API Workers.
import { z } from "zod";

/** Kode divisi: huruf dan angka, maksimal 10 karakter, disimpan huruf besar. */
const divisionCodeSchema = z
  .string({ error: "Kode divisi wajib diisi." })
  .trim()
  .toUpperCase()
  .regex(/^[A-Z0-9]{1,10}$/, {
    error: "Kode divisi hanya huruf dan angka, maksimal 10 karakter.",
  });

const divisionNameSchema = z
  .string({ error: "Nama divisi wajib diisi." })
  .trim()
  .min(1, { error: "Nama divisi wajib diisi." })
  .max(80, { error: "Nama divisi maksimal 80 karakter." });

/** Body `POST /api/divisions`. */
export const divisionCreateSchema = z.object({
  code: divisionCodeSchema,
  name: divisionNameSchema,
});

/** Body `PATCH /api/divisions/:id`. Minimal satu field harus dikirim. */
export const divisionUpdateSchema = z
  .object({
    code: divisionCodeSchema.optional(),
    name: divisionNameSchema.optional(),
    active: z.boolean({ error: "active harus true atau false." }).optional(),
  })
  .refine((value) => Object.values(value).some((v) => v !== undefined), {
    error: "Tidak ada perubahan yang dikirim.",
  });

export type DivisionCreateInput = z.output<typeof divisionCreateSchema>;
export type DivisionUpdateInput = z.output<typeof divisionUpdateSchema>;
