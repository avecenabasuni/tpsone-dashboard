// Schema zod produk (master data). Dipakai route (validasi di boundary) dan UI
// (form). Agnostik runtime: tanpa DOM dan tanpa API Workers.
import { z } from "zod";

/** Warna default produk jika tidak dikirim. */
export const DEFAULT_PRODUCT_COLOR = "#64748b";

/** Panjang maksimal nama produk. */
export const PRODUCT_NAME_MAX = 80;

const productNameSchema = z
  .string({ error: "Nama produk wajib diisi." })
  .trim()
  .min(1, { error: "Nama produk wajib diisi." })
  .max(PRODUCT_NAME_MAX, {
    error: `Nama produk maksimal ${PRODUCT_NAME_MAX} karakter.`,
  });

/** Warna hex `#rrggbb`. Disimpan dalam huruf kecil. */
const productColorSchema = z
  .string({ error: "Warna harus berupa teks." })
  .trim()
  .regex(/^#[0-9a-fA-F]{6}$/, { error: "Warna harus berformat #rrggbb." })
  .transform((value) => value.toLowerCase());

/** Body `POST /api/products`. Produk baru selalu aktif. */
export const productCreateSchema = z.object({
  name: productNameSchema,
  color: productColorSchema.default(DEFAULT_PRODUCT_COLOR),
});

/** Body `PATCH /api/products/:id`. Minimal satu field harus dikirim. */
export const productUpdateSchema = z
  .object({
    name: productNameSchema.optional(),
    color: productColorSchema.optional(),
    active: z.boolean({ error: "active harus true atau false." }).optional(),
  })
  .refine((value) => Object.values(value).some((v) => v !== undefined), {
    error: "Tidak ada perubahan yang dikirim.",
  });

/** Query `GET /api/products`. `active=1` hanya mengembalikan produk aktif. */
export const productListQuerySchema = z.object({
  active: z
    .enum(["0", "1"], { error: "active harus 0 atau 1." })
    .default("0")
    .transform((value) => value === "1"),
});

export type ProductCreateInput = z.output<typeof productCreateSchema>;
export type ProductUpdateInput = z.output<typeof productUpdateSchema>;
