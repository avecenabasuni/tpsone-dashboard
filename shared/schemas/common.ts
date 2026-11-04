// Schema zod bersama untuk bagian request yang berulang. Agnostik runtime.
import { z } from "zod";

/** Parameter path `:id`. Nilainya berupa UUID atau ID seed yang mudah dibaca. */
export const idParamSchema = z.object({
  id: z
    .string({ error: "ID tidak valid." })
    .trim()
    .min(1, { error: "ID tidak valid." })
    .max(64, { error: "ID tidak valid." }),
});
