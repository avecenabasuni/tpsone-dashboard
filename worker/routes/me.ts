import { Hono } from "hono";
import type { AppEnv } from "../app-env";
import { buildMe } from "../services/me";

/** `GET /api/me`: actor dan flag izin untuk UI. Wajib login (di belakang `withSession`). */
export const meRoutes = new Hono<AppEnv>().get("/", (c) =>
  c.json(buildMe(c.var.actor, c.var.tenants)),
);
