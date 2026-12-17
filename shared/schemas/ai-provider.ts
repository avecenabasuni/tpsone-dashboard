// Schema zod provider AI (menu API, khusus admin). Dipakai route dan form UI.
import { z } from "zod";
import { AI_PROVIDER_KINDS } from "../ai-provider";

const nameSchema = z
  .string({ error: "Nama wajib diisi." })
  .trim()
  .min(1, { error: "Nama wajib diisi." })
  .max(60, { error: "Nama maksimal 60 karakter." });

/** Hanya https: request ke provider membawa API key. */
const baseUrlSchema = z
  .string({ error: "Base URL tidak valid." })
  .trim()
  .max(300, { error: "Base URL maksimal 300 karakter." })
  .refine((value) => /^https:\/\/[^\s/$.?#].[^\s]*$/i.test(value), {
    error: "Base URL harus diawali https:// dan berupa alamat yang valid.",
  })
  .transform((value) => value.replace(/\/+$/, ""));

const apiKeySchema = z
  .string({ error: "API key wajib diisi." })
  .trim()
  .min(8, { error: "API key terlalu pendek." })
  .max(500, { error: "API key terlalu panjang." });

const modelSchema = z
  .string({ error: "Model wajib diisi." })
  .trim()
  .min(1, { error: "Model wajib diisi." })
  .max(200, { error: "Model maksimal 200 karakter." });

const kindSchema = z.enum(AI_PROVIDER_KINDS, {
  error: "Jenis provider tidak dikenal.",
});

/** Body `POST /api/ai-providers`. OpenAI-compatible wajib punya base URL. */
export const aiProviderCreateSchema = z
  .object({
    name: nameSchema,
    kind: kindSchema,
    base_url: baseUrlSchema.nullable().optional(),
    api_key: apiKeySchema,
    model: modelSchema,
  })
  .refine((value) => value.kind !== "openai_compatible" || !!value.base_url, {
    path: ["base_url"],
    error: "Base URL wajib diisi untuk provider OpenAI-compatible.",
  });
export type AiProviderCreateInput = z.infer<typeof aiProviderCreateSchema>;

/**
 * Body `PATCH /api/ai-providers/:id`. Jenis tidak bisa diubah. API key
 * kosong/tidak dikirim = tetap memakai key lama.
 */
export const aiProviderUpdateSchema = z
  .object({
    name: nameSchema.optional(),
    base_url: baseUrlSchema.nullable().optional(),
    api_key: z
      .union([z.literal(""), apiKeySchema])
      .optional()
      .transform((value) => (value === "" ? undefined : value)),
    model: modelSchema.optional(),
  })
  .refine((value) => Object.values(value).some((v) => v !== undefined), {
    error: "Tidak ada perubahan yang dikirim.",
  });
export type AiProviderUpdateInput = z.infer<typeof aiProviderUpdateSchema>;

/** Maksimal provider dalam urutan failover. */
export const MAX_PROVIDER_CHAIN = 10;

/**
 * Body `PUT /api/ai-providers/chain`: urutan failover. `order` = provider
 * aktif dari prioritas tertinggi; provider di luar daftar nonaktif.
 * `builtin_fallback` = OpenRouter bawaan dipakai sebagai cadangan terakhir.
 */
export const aiProviderChainSchema = z.object({
  order: z
    .array(z.string({ error: "Provider tidak valid." }).min(1).max(64), {
      error: "Urutan provider harus berupa daftar.",
    })
    .max(MAX_PROVIDER_CHAIN, {
      error: `Maksimal ${MAX_PROVIDER_CHAIN} provider aktif.`,
    })
    .refine((ids) => new Set(ids).size === ids.length, {
      error: "Provider tidak boleh muncul dua kali.",
    }),
  builtin_fallback: z.boolean({
    error: "builtin_fallback harus true atau false.",
  }),
});
export type AiProviderChainInput = z.infer<typeof aiProviderChainSchema>;
