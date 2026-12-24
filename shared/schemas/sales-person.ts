// Schema zod sales (account manager). Dipakai route dan UI. Agnostik runtime.
import { z } from "zod";
import {
  masterIdSchema,
  masterNameSchema,
  masterSearchQuerySchema,
} from "./customer";

/** Query `GET /api/sales-people`. */
export const salesSearchQuerySchema = masterSearchQuerySchema.extend({
  division_id: masterIdSchema("Divisi tidak valid.").optional(),
});

/** Body `POST /api/sales-people` (find-or-create). Divisi wajib. */
export const salesPersonCreateSchema = z.object({
  name: masterNameSchema,
  division_id: masterIdSchema("Divisi sales wajib dipilih."),
});

/** Body `PATCH /api/sales-people/:id`: nama, dan email untuk draft pesan. Kosong menghapusnya. */
export const salesPersonRenameSchema = z.object({
  name: masterNameSchema,
  email: z
    .union([
      z.literal(""),
      z.email({ error: "Email tidak valid." }).max(254, {
        error: "Email maksimal 254 karakter.",
      }),
    ])
    .optional(),
});

export type SalesPersonCreateInput = z.output<typeof salesPersonCreateSchema>;
export type SalesPersonRenameInput = z.output<typeof salesPersonRenameSchema>;
