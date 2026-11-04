// Route sales. Hanya definisi route, validasi (`validate`), dan pemanggilan
// service. Tidak ada logika bisnis atau pengecekan role di sini.
import { Hono } from "hono";
import {
  salesPersonCreateSchema,
  salesSearchQuerySchema,
} from "../../shared/schemas/sales-person";
import type { AppEnv } from "../app-env";
import { validate } from "../middleware/validate";
import { createServiceCtx } from "../services/context";
import {
  findOrCreateSalesPerson,
  searchSalesPeople,
} from "../services/sales-people";

export const salesPeopleRoutes = new Hono<AppEnv>()
  .get("/", validate("query", salesSearchQuerySchema), async (c) => {
    const { q, division_id } = c.req.valid("query");
    return c.json(
      await searchSalesPeople(createServiceCtx(c), {
        q,
        divisionId: division_id,
      }),
    );
  })
  .post("/", validate("json", salesPersonCreateSchema), async (c) => {
    const result = await findOrCreateSalesPerson(
      createServiceCtx(c),
      c.req.valid("json"),
    );
    if (result.created) {
      return c.json(result, 201);
    }
    return c.json(result, 200);
  });
