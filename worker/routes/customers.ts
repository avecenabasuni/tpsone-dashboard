// Route customer. Hanya definisi route, validasi (`validate`), dan pemanggilan
// service. Tidak ada logika bisnis atau pengecekan role di sini.
import { Hono } from "hono";
import {
  customerNameSchema,
  masterSearchQuerySchema,
} from "../../shared/schemas/customer";
import type { AppEnv } from "../app-env";
import { validate } from "../middleware/validate";
import { createServiceCtx } from "../services/context";
import { findOrCreateCustomer, searchCustomers } from "../services/customers";

export const customerRoutes = new Hono<AppEnv>()
  .get("/", validate("query", masterSearchQuerySchema), async (c) => {
    const { q } = c.req.valid("query");
    return c.json(await searchCustomers(createServiceCtx(c), q));
  })
  .post("/", validate("json", customerNameSchema), async (c) => {
    const result = await findOrCreateCustomer(
      createServiceCtx(c),
      c.req.valid("json"),
    );
    if (result.created) {
      return c.json(result, 201);
    }
    return c.json(result, 200);
  });
