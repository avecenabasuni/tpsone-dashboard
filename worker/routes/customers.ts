// Route customer. Hanya definisi route, validasi (`validate`), dan pemanggilan
// service. Tidak ada logika bisnis atau pengecekan role di sini.
import { Hono } from "hono";
import { idParamSchema } from "../../shared/schemas/common";
import {
  customerNameSchema,
  masterSearchQuerySchema,
  mergeSchema,
} from "../../shared/schemas/customer";
import type { AppEnv } from "../app-env";
import { validate } from "../middleware/validate";
import { createServiceCtx } from "../services/context";
import {
  findOrCreateCustomer,
  mergeCustomer,
  renameCustomer,
  searchCustomers,
} from "../services/customers";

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
  })
  .patch(
    "/:id",
    validate("param", idParamSchema),
    validate("json", customerNameSchema),
    async (c) => {
      const { id } = c.req.valid("param");
      return c.json(
        await renameCustomer(createServiceCtx(c), id, c.req.valid("json")),
      );
    },
  )
  .post(
    "/:id/merge",
    validate("param", idParamSchema),
    validate("json", mergeSchema),
    async (c) => {
      const { id } = c.req.valid("param");
      return c.json(
        await mergeCustomer(createServiceCtx(c), id, c.req.valid("json")),
      );
    },
  );
