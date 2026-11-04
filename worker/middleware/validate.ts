// Validasi input route dengan zod. Semua route wajib memakai `validate()`,
// bukan `zValidator` langsung.
//
// `zValidator` bawaan membalas 400 dengan bentuk sendiri. Hook di sini justru
// melempar `ZodError`, sehingga `onError` (worker/middleware/error.ts) membalas
// format standar `{ error: { code: "validation", message, fields, requestId } }`.
import { zValidator } from "@hono/zod-validator";
import type { ValidationTargets } from "hono";
import type { ZodType } from "zod";

/**
 * @param target bagian request yang divalidasi: `json`, `query`, `param`, dan lainnya.
 * @param schema schema zod. Schema yang dipakai client dan server ada di `shared/schemas/`.
 */
export function validate<
  Target extends keyof ValidationTargets,
  T extends ZodType,
>(target: Target, schema: T) {
  return zValidator(target, schema, (result) => {
    if (!result.success) {
      throw result.error;
    }
  });
}
