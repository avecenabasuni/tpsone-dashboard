// Route laporan. Hanya definisi route, validasi (`validate`), dan pemanggilan
// service. Tidak ada logika bisnis atau pengecekan role di sini.
import { Hono } from "hono";
import { reportSummaryQuerySchema } from "../../shared/schemas/report";
import type { AppEnv } from "../app-env";
import { validate } from "../middleware/validate";
import { createServiceCtx } from "../services/context";
import { reportSummary } from "../services/reports";

export const reportRoutes = new Hono<AppEnv>().get(
  "/summary",
  validate("query", reportSummaryQuerySchema),
  async (c) => {
    return c.json(
      await reportSummary(createServiceCtx(c), c.req.valid("query")),
    );
  },
);
