// Route target per produk. Hanya validasi dan pemanggilan service; cek izin
// (admin untuk tulis) ada di service.
import { Hono } from "hono";
import { idParamSchema } from "../../shared/schemas/common";
import {
  targetListQuerySchema,
  targetUpsertSchema,
} from "../../shared/schemas/targets";
import type { AppEnv } from "../app-env";
import { validate } from "../middleware/validate";
import { createServiceCtx } from "../services/context";
import { deleteTarget, listTargets, upsertTarget } from "../services/targets";

export const targetRoutes = new Hono<AppEnv>()
  .get("/", validate("query", targetListQuerySchema), async (c) =>
    c.json(await listTargets(createServiceCtx(c), c.req.valid("query").year)),
  )
  .put("/", validate("json", targetUpsertSchema), async (c) =>
    c.json(await upsertTarget(createServiceCtx(c), c.req.valid("json"))),
  )
  .delete("/:id", validate("param", idParamSchema), async (c) =>
    c.json(await deleteTarget(createServiceCtx(c), c.req.valid("param").id)),
  );
