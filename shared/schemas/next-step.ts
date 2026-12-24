// Schema langkah berikutnya yang disarankan AI. Dipakai UI; server memvalidasi ulang.
import { z } from "zod";
import { isoDateSchema } from "./common";

/** Body `PUT /api/next-steps/:id`: abaikan saran, atau tampilkan lagi. */
export const nextStepDismissSchema = z.object({ dismissed: z.boolean() });

/** Body `POST /api/next-steps/:id/save`: simpan saran sebagai tindak lanjut di deal. */
export const nextStepSaveSchema = z.object({
  summary: z.string().trim().min(1).max(2000),
  assignee: z.string().trim().max(120).nullable(),
  deadline: isoDateSchema,
  deadline_time: z
    .string()
    .regex(/^([01]\d|2[0-3]):[0-5]\d$/)
    .nullable(),
});
