// Route settings aplikasi. Hanya definisi route, validasi, dan pemanggilan service.
import { Hono } from "hono";
import { aiUsageQuerySchema } from "../../shared/schemas/chat";
import { settingsUpdateSchema } from "../../shared/schemas/settings";
import type { AppEnv } from "../app-env";
import { validate } from "../middleware/validate";
import { aiUsageSummary, listAiModels } from "../services/ai-admin";
import { createServiceCtx } from "../services/context";
import { getSettings, updateSettings } from "../services/settings";

export const settingsRoutes = new Hono<AppEnv>()
  .get("/", async (c) => {
    return c.json(await getSettings(createServiceCtx(c)));
  })
  .get("/ai-models", async (c) => {
    return c.json(await listAiModels(createServiceCtx(c)));
  })
  .get("/ai-usage", validate("query", aiUsageQuerySchema), async (c) => {
    return c.json(
      await aiUsageSummary(createServiceCtx(c), c.req.valid("query").month),
    );
  })
  .patch("/", validate("json", settingsUpdateSchema), async (c) => {
    return c.json(
      await updateSettings(createServiceCtx(c), c.req.valid("json")),
    );
  });
