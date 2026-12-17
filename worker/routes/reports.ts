// Route laporan. Hanya definisi route, validasi (`validate`), dan pemanggilan
// service. Tidak ada logika bisnis atau pengecekan role di sini.
import { Hono } from "hono";
import { reportSummaryQuerySchema } from "../../shared/schemas/report";
import { insightsQuerySchema } from "../../shared/schemas/targets";
import type { AppEnv } from "../app-env";
import { validate } from "../middleware/validate";
import { createServiceCtx } from "../services/context";
import { getInsights } from "../services/insights";
import { reportSummary } from "../services/reports";

export const reportRoutes = new Hono<AppEnv>()
  .get("/summary", validate("query", reportSummaryQuerySchema), async (c) => {
    return c.json(
      await reportSummary(createServiceCtx(c), c.req.valid("query")),
    );
  })
  .get("/insights", validate("query", insightsQuerySchema), async (c) => {
    return c.json(await getInsights(createServiceCtx(c), c.req.valid("query")));
  });
