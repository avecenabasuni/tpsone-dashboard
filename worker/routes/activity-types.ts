// Route tipe aktivitas. Hanya definisi route, validasi (`validate`), dan
// pemanggilan service. Tidak ada logika bisnis atau pengecekan role di sini.
import { Hono } from "hono";
import { activityTypeNameSchema } from "../../shared/schemas/activity";
import { masterSearchQuerySchema } from "../../shared/schemas/customer";
import type { AppEnv } from "../app-env";
import { validate } from "../middleware/validate";
import {
  findOrCreateActivityType,
  searchActivityTypes,
} from "../services/activity-types";
import { createServiceCtx } from "../services/context";

export const activityTypeRoutes = new Hono<AppEnv>()
  .get("/", validate("query", masterSearchQuerySchema), async (c) => {
    const { q } = c.req.valid("query");
    return c.json(await searchActivityTypes(createServiceCtx(c), q));
  })
  .post("/", validate("json", activityTypeNameSchema), async (c) => {
    const result = await findOrCreateActivityType(
      createServiceCtx(c),
      c.req.valid("json"),
    );
    if (result.created) {
      return c.json(result, 201);
    }
    return c.json(result, 200);
  });
