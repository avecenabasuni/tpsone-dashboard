// Schema zod stage project. Dipakai route (validasi di boundary) dan form UI.
// Agnostik runtime.
import { z } from "zod";
import { STAGE_KEYS } from "../stages";
import { idParamSchema, isoDateSchema } from "./common";

/** Body `POST /api/projects/:id/stages`. Tanggal kosong berarti hari ini (Asia/Jakarta). */
export const stageCreateSchema = z.object({
  stage: z.enum(STAGE_KEYS, { error: "Stage tidak dikenal." }),
  date: isoDateSchema.optional(),
});

/** Body `PATCH /api/projects/:id/stages/:stageId`. Hanya tanggal yang bisa diubah. */
export const stageDateUpdateSchema = z.object({
  date: isoDateSchema,
});

/** Parameter path `:id` (project) dan `:stageId`. */
export const stageParamSchema = idParamSchema.extend({
  stageId: z
    .string({ error: "ID stage tidak valid." })
    .trim()
    .min(1, { error: "ID stage tidak valid." })
    .max(64, { error: "ID stage tidak valid." }),
});

export type StageCreateInput = z.output<typeof stageCreateSchema>;
export type StageDateUpdateInput = z.output<typeof stageDateUpdateSchema>;
