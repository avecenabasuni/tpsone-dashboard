// Route koneksi Google Workspace. Hanya definisi route dan pemanggilan service.
import { Hono } from "hono";
import type { AppEnv } from "../app-env";
import { createServiceCtx } from "../services/context";
import { getGoogleStatus, testGoogleConnection } from "../services/google";

export const googleRoutes = new Hono<AppEnv>()
  .get("/status", async (c) => {
    return c.json(await getGoogleStatus(createServiceCtx(c)));
  })
  .post("/test", async (c) => {
    return c.json(await testGoogleConnection(createServiceCtx(c), c.env));
  });
