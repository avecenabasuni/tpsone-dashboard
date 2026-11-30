// Route pengelolaan Tenant (Admin_Global). Hanya definisi route, validasi
// (`validate`), dan pemanggilan service. Izin dicek di service.
import { Hono } from "hono";
import { idParamSchema } from "../../shared/schemas/common";
import { tenantNameBodySchema } from "../../shared/schemas/tenant";
import type { AppEnv } from "../app-env";
import { validate } from "../middleware/validate";
import { createServiceCtx } from "../services/context";
import {
  archiveTenant,
  createTenant,
  listTenants,
  renameTenant,
} from "../services/tenants";

export const tenantRoutes = new Hono<AppEnv>()
  .get("/", async (c) => {
    const items = await listTenants(createServiceCtx(c));
    return c.json(items);
  })
  .post("/", validate("json", tenantNameBodySchema), async (c) => {
    const created = await createTenant(
      createServiceCtx(c),
      c.req.valid("json"),
    );
    return c.json(created, 201);
  })
  .patch(
    "/:id",
    validate("param", idParamSchema),
    validate("json", tenantNameBodySchema),
    async (c) => {
      const { id } = c.req.valid("param");
      const updated = await renameTenant(
        createServiceCtx(c),
        id,
        c.req.valid("json"),
      );
      return c.json(updated);
    },
  )
  .post("/:id/archive", validate("param", idParamSchema), async (c) => {
    const { id } = c.req.valid("param");
    const archived = await archiveTenant(createServiceCtx(c), id);
    return c.json(archived);
  });
