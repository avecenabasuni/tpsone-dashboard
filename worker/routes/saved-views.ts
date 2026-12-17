// Route tampilan tersimpan. Pembatasan ke milik actor ada di service.
import { Hono } from "hono";
import { idParamSchema } from "../../shared/schemas/common";
import {
  savedViewCreateSchema,
  savedViewListQuerySchema,
  savedViewUpdateSchema,
} from "../../shared/schemas/saved-views";
import type { AppEnv } from "../app-env";
import { validate } from "../middleware/validate";
import { createServiceCtx } from "../services/context";
import {
  createSavedView,
  deleteSavedView,
  listSavedViews,
  updateSavedView,
} from "../services/saved-views";

export const savedViewRoutes = new Hono<AppEnv>()
  .get("/", validate("query", savedViewListQuerySchema), async (c) =>
    c.json(
      await listSavedViews(createServiceCtx(c), c.req.valid("query").page),
    ),
  )
  .post("/", validate("json", savedViewCreateSchema), async (c) =>
    c.json(
      await createSavedView(createServiceCtx(c), c.req.valid("json")),
      201,
    ),
  )
  .patch(
    "/:id",
    validate("param", idParamSchema),
    validate("json", savedViewUpdateSchema),
    async (c) =>
      c.json(
        await updateSavedView(
          createServiceCtx(c),
          c.req.valid("param").id,
          c.req.valid("json"),
        ),
      ),
  )
  .delete("/:id", validate("param", idParamSchema), async (c) =>
    c.json(await deleteSavedView(createServiceCtx(c), c.req.valid("param").id)),
  );
