// Route personnel. Hanya definisi route, validasi (`validate`), dan pemanggilan
// service. Tidak ada logika bisnis atau pengecekan role di sini.
import { Hono } from "hono";
import { idParamSchema } from "../../shared/schemas/common";
import {
  personnelCreateSchema,
  personnelListQuerySchema,
  personnelProductsSchema,
  personnelUpdateSchema,
} from "../../shared/schemas/personnel";
import type { AppEnv } from "../app-env";
import { validate } from "../middleware/validate";
import { createServiceCtx } from "../services/context";
import {
  createPersonnel,
  listPersonnel,
  setPersonnelProducts,
  updatePersonnel,
} from "../services/personnel";

export const personnelRoutes = new Hono<AppEnv>()
  .get("/", validate("query", personnelListQuerySchema), async (c) => {
    const { include_inactive, tenant_id, role, scope } = c.req.valid("query");
    const items = await listPersonnel(createServiceCtx(c), {
      includeInactive: include_inactive,
      tenantId: tenant_id,
      role,
      scope,
    });
    return c.json(items);
  })
  .post("/", validate("json", personnelCreateSchema), async (c) => {
    const created = await createPersonnel(
      createServiceCtx(c),
      c.req.valid("json"),
    );
    return c.json(created, 201);
  })
  .patch(
    "/:id",
    validate("param", idParamSchema),
    validate("json", personnelUpdateSchema),
    async (c) => {
      const { id } = c.req.valid("param");
      const updated = await updatePersonnel(
        createServiceCtx(c),
        id,
        c.req.valid("json"),
      );
      return c.json(updated);
    },
  )
  .put(
    "/:id/products",
    validate("param", idParamSchema),
    validate("json", personnelProductsSchema),
    async (c) => {
      const { id } = c.req.valid("param");
      const updated = await setPersonnelProducts(
        createServiceCtx(c),
        id,
        c.req.valid("json"),
      );
      return c.json(updated);
    },
  );
