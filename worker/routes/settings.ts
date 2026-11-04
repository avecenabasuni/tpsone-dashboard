// Route settings aplikasi. Hanya definisi route, validasi, dan pemanggilan service.
import { Hono } from "hono";
import { settingsUpdateSchema } from "../../shared/schemas/settings";
import type { AppEnv } from "../app-env";
import { validate } from "../middleware/validate";
import { createServiceCtx } from "../services/context";
import { getSettings, updateSettings } from "../services/settings";

export const settingsRoutes = new Hono<AppEnv>()
  .get("/", async (c) => {
    return c.json(await getSettings(createServiceCtx(c)));
  })
  .patch("/", validate("json", settingsUpdateSchema), async (c) => {
    return c.json(
      await updateSettings(createServiceCtx(c), c.req.valid("json")),
    );
  });
