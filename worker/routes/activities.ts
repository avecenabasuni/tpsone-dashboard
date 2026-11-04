// Route aktivitas. Hanya definisi route, validasi (`validate`), dan pemanggilan
// service. Tidak ada logika bisnis atau pengecekan role di sini.
import { Hono } from "hono";
import {
  activityCreateSchema,
  activityListQuerySchema,
  activityUpdateSchema,
} from "../../shared/schemas/activity";
import { idParamSchema } from "../../shared/schemas/common";
import type { AppEnv } from "../app-env";
import { validate } from "../middleware/validate";
import {
  createActivity,
  deleteActivity,
  listActivities,
  updateActivity,
} from "../services/activities";
import { createServiceCtx } from "../services/context";

export const activityRoutes = new Hono<AppEnv>()
  .get("/", validate("query", activityListQuerySchema), async (c) => {
    const items = await listActivities(
      createServiceCtx(c),
      c.req.valid("query"),
    );
    return c.json({ items });
  })
  .post("/", validate("json", activityCreateSchema), async (c) => {
    const created = await createActivity(
      createServiceCtx(c),
      c.req.valid("json"),
    );
    return c.json(created, 201);
  })
  .patch(
    "/:id",
    validate("param", idParamSchema),
    validate("json", activityUpdateSchema),
    async (c) => {
      const { id } = c.req.valid("param");
      return c.json(
        await updateActivity(createServiceCtx(c), id, c.req.valid("json")),
      );
    },
  )
  .delete("/:id", validate("param", idParamSchema), async (c) => {
    const { id } = c.req.valid("param");
    return c.json(await deleteActivity(createServiceCtx(c), id));
  });
