// Schema zod profil personnel. Dipakai route (validasi di boundary) dan UI
// (form). Agnostik runtime: tanpa DOM dan tanpa API Workers.
//
// Nama field memakai snake_case sesuai kontrak API (`full_name`, `is_admin`,
// `product_ids`). Penugasan produk tidak diubah lewat PATCH; `product_ids`
// hanya diterima saat create.
import { z } from "zod";
import { ROLES } from "../org";

/** Batas jumlah produk per personnel pada satu request. */
export const MAX_PRODUCT_IDS = 50;

/** Pesan saat staff tidak memegang produk aktif. Dipakai server dan form UI. */
export const STAFF_PRODUCT_MESSAGE = "Staff wajib memegang minimal 1 produk.";
const PRODUCT_ASSIGN_MESSAGE =
  "Penugasan produk diubah lewat PUT /api/personnel/:id/products.";

/**
 * Email di-trim dan diubah ke huruf kecil, lalu dicek akhirannya. Huruf besar
 * tidak ditolak, cukup dinormalisasi.
 */
export const bercaEmailSchema = z
  .string({ error: "Email wajib diisi." })
  .trim()
  .toLowerCase()
  .max(254, { error: "Email terlalu panjang." })
  .regex(/^[^\s@]+@berca\.co\.id$/, {
    error: "Email harus berakhiran @berca.co.id.",
  });

/** Nama satu baris: tanpa baris baru, tab, atau karakter kontrol tersembunyi. */
const PLAIN_TEXT = /^[^\p{Cc}\p{Cf}\u2028\u2029]*$/u;

const fullNameSchema = z
  .string({ error: "Nama lengkap wajib diisi." })
  .trim()
  .min(1, { error: "Nama lengkap wajib diisi." })
  .max(120, { error: "Nama lengkap maksimal 120 karakter." })
  .regex(PLAIN_TEXT, {
    error: "Nama lengkap tidak boleh berisi baris baru atau karakter khusus.",
  });

const shortNameSchema = z
  .string({ error: "Nama panggilan wajib diisi." })
  .trim()
  .min(1, { error: "Nama panggilan wajib diisi." })
  .max(40, { error: "Nama panggilan maksimal 40 karakter." })
  .regex(PLAIN_TEXT, {
    error: "Nama panggilan tidak boleh berisi baris baru atau karakter khusus.",
  });

/** Jabatan opsional. String kosong disimpan sebagai null. */
const titleSchema = z
  .string({ error: "Jabatan harus berupa teks." })
  .trim()
  .max(120, { error: "Jabatan maksimal 120 karakter." })
  .regex(PLAIN_TEXT, {
    error: "Jabatan tidak boleh berisi baris baru atau karakter khusus.",
  })
  .transform((value) => (value === "" ? null : value))
  .nullable()
  .optional();

const roleSchema = z.enum(ROLES, {
  error: "Role harus staff, spv, manager, gm, atau admin.",
});

/** Atasan langsung. `null` = tanpa atasan (GM, admin, atau belum diatur). */
const supervisorIdSchema = z
  .string({ error: "Atasan tidak valid." })
  .trim()
  .min(1, { error: "Atasan tidak valid." })
  .max(64, { error: "Atasan tidak valid." })
  .nullable();

export const productIdsSchema = z
  .array(z.string().min(1, { error: "ID produk tidak valid." }), {
    error: "product_ids harus berupa daftar.",
  })
  .max(MAX_PRODUCT_IDS, {
    error: `Maksimal ${MAX_PRODUCT_IDS} produk per personnel.`,
  })
  .transform((ids) => [...new Set(ids)]);

/** Pesan saat `product_ids` dikirim tanpa `tenant_id` di `POST /api/personnel`. */
export const PRODUCT_NEEDS_TENANT_MESSAGE =
  "Pilih tim dulu sebelum memilih produk.";

const tenantIdFieldSchema = z
  .string({ error: "Tim tidak valid." })
  .trim()
  .min(1, { error: "Tim tidak valid." })
  .max(64, { error: "Tim tidak valid." });

/**
 * Body `POST /api/personnel`. `tenant_id` opsional (MT-10, MT-15 Tahap_2):
 * - dengan `tenant_id`: personnel langsung menjadi Anggota aktif Tenant itu,
 *   dan staff wajib memegang minimal 1 produk Tenant itu;
 * - tanpa `tenant_id`: personnel dibuat tanpa keanggotaan dan tanpa syarat
 *   produk, dan `product_ids` tidak boleh diisi (penugasan butuh Tenant).
 */
export const personnelCreateSchema = z
  .object({
    full_name: fullNameSchema,
    short_name: shortNameSchema,
    whatsapp_number: z.string().trim().max(32).nullable().optional(),
    title: titleSchema,
    email: bercaEmailSchema,
    role: roleSchema,
    supervisor_id: supervisorIdSchema.default(null),
    tenant_id: tenantIdFieldSchema.optional(),
    product_ids: productIdsSchema.default([]),
  })
  .superRefine((value, ctx) => {
    // `product_ids` tanpa `tenant_id` ditolak di service, setelah cek izin,
    // supaya non admin tetap mendapat 403.
    if (value.tenant_id === undefined) return;
    if (value.role === "staff" && value.product_ids.length === 0) {
      ctx.addIssue({
        code: "custom",
        path: ["product_ids"],
        message: STAFF_PRODUCT_MESSAGE,
      });
    }
  });

/**
 * Body `PATCH /api/personnel/:id`. Semua field opsional, minimal satu field
 * harus dikirim. `product_ids` ditolak dengan pesan yang menunjuk endpoint
 * penugasan produk.
 */
export const personnelUpdateSchema = z
  .object({
    full_name: fullNameSchema.optional(),
    short_name: shortNameSchema.optional(),
    whatsapp_number: z.string().trim().max(32).nullable().optional(),
    title: titleSchema,
    email: bercaEmailSchema.optional(),
    role: roleSchema.optional(),
    supervisor_id: supervisorIdSchema.optional(),
    active: z.boolean({ error: "active harus true atau false." }).optional(),
    product_ids: z
      .unknown()
      .refine(() => false, { error: PRODUCT_ASSIGN_MESSAGE })
      .optional(),
  })
  .refine((value) => Object.values(value).some((v) => v !== undefined), {
    error: "Tidak ada perubahan yang dikirim.",
  });

/**
 * Query `GET /api/personnel`. `include_inactive=1` hanya berlaku untuk admin
 * (dicek di service). `tenant_id` menyempit ke satu Tenant dan `role` ke satu
 * role untuk pilihan form. `scope=all` (hanya Admin_Global, dicek di service)
 * memuat semua personnel, termasuk yang tanpa keanggotaan.
 */
export const personnelListQuerySchema = z
  .object({
    tenant_id: tenantIdFieldSchema.optional(),
    role: roleSchema.optional(),
    scope: z.enum(["all"], { error: "scope harus all." }).optional(),
    include_inactive: z
      .enum(["0", "1"], { error: "include_inactive harus 0 atau 1." })
      .default("0")
      .transform((value) => value === "1"),
  })
  .refine((value) => !(value.scope === "all" && value.tenant_id), {
    path: ["tenant_id"],
    error: "tenant_id tidak dapat dipakai bersama scope=all.",
  });

/**
 * Body `PUT /api/personnel/:id/products`: daftar penuh produk Tenant itu yang
 * dipegang setelah perubahan (bukan delta). Daftar kosong diterima di sini. Aturan
 * minimal 1 produk aktif untuk staff dicek di service, karena bergantung pada
 * role target.
 */
export const personnelProductsSchema = z.object({
  /**
   * Tenant penugasan. Tanpa nilai, dipakai Tenant tunggal di Pilihan_Tenant
   * (dicek di service). Di luar Pilihan_Tenant dibalas 404.
   */
  tenant_id: tenantIdFieldSchema.optional(),
  product_ids: productIdsSchema,
});

/**
 * Body `PATCH /api/me/profile`: data profil yang boleh diubah user sendiri.
 * Email, role, atasan, tim, dan status aktif tetap diatur admin/manager.
 */
export const ownProfileUpdateSchema = z
  .object({
    full_name: fullNameSchema.optional(),
    short_name: shortNameSchema.optional(),
    title: titleSchema,
  })
  .strict()
  .refine((value) => Object.values(value).some((v) => v !== undefined), {
    error: "Tidak ada perubahan yang dikirim.",
  });

export type OwnProfileUpdateInput = z.output<typeof ownProfileUpdateSchema>;
export type PersonnelCreateInput = z.output<typeof personnelCreateSchema>;
export type PersonnelUpdateInput = z.output<typeof personnelUpdateSchema>;
export type PersonnelProductsInput = z.output<typeof personnelProductsSchema>;
