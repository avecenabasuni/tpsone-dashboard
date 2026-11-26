// Route kotak saran. Hanya definisi route, validasi (`validate`), dan
// pemanggilan service. Pengecekan izin ada di service.
import { Hono } from "hono";
import { idParamSchema } from "../../shared/schemas/common";
import {
  suggestionCreateSchema,
  suggestionListQuerySchema,
  suggestionStatusUpdateSchema,
} from "../../shared/schemas/suggestion";
import type { AppEnv } from "../app-env";
import { validate } from "../middleware/validate";
import { createServiceCtx } from "../services/context";
import {
  createSuggestion,
  listImplementedSuggestions,
  listSuggestions,
  updateSuggestionStatus,
} from "../services/suggestions";

export const suggestionRoutes = new Hono<AppEnv>()
  .get("/", validate("query", suggestionListQuerySchema), async (c) => {
    return c.json(
      await listSuggestions(createServiceCtx(c), c.req.valid("query")),
    );
  })
  .get("/implemented", async (c) =>
    c.json(await listImplementedSuggestions(createServiceCtx(c))),
  )
  .post("/", validate("json", suggestionCreateSchema), async (c) => {
    const created = await createSuggestion(
      createServiceCtx(c),
      c.req.valid("json"),
    );
    return c.json(created, 201);
  })
  .patch(
    "/:id",
    validate("param", idParamSchema),
    validate("json", suggestionStatusUpdateSchema),
    async (c) => {
      const { id } = c.req.valid("param");
      return c.json(
        await updateSuggestionStatus(
          createServiceCtx(c),
          id,
          c.req.valid("json"),
        ),
      );
    },
  );
