// Route pengelolaan Tenant (Admin_Global). Hanya definisi route, validasi
// (`validate`), dan pemanggilan service. Izin dicek di service.
import { Hono } from "hono";
import { idParamSchema } from "../../shared/schemas/common";
import {
  tenantBodySchema,
  tenantDeleteBodySchema,
  tenantMemberAddSchema,
  tenantMemberParamSchema,
  tenantMemberUpdateSchema,
} from "../../shared/schemas/tenant";
import type { AppEnv } from "../app-env";
import { validate } from "../middleware/validate";
import { createServiceCtx } from "../services/context";
import {
  addTenantMember,
  listTenantMembers,
  updateTenantMember,
} from "../services/tenant-members";
import {
  archiveTenant,
  createTenant,
  deleteTenant,
  getDeletePreview,
  getReactivationPreview,
  listTenants,
  reactivateTenant,
  renameTenant,
} from "../services/tenants";

export const tenantRoutes = new Hono<AppEnv>()
  .get("/", async (c) => {
    const items = await listTenants(createServiceCtx(c));
    return c.json(items);
  })
  .post("/", validate("json", tenantBodySchema), async (c) => {
    const created = await createTenant(
      createServiceCtx(c),
      c.req.valid("json"),
    );
    return c.json(created, 201);
  })
  .patch(
    "/:id",
    validate("param", idParamSchema),
    validate("json", tenantBodySchema),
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
  })
  .get(
    "/:id/reactivation-preview",
    validate("param", idParamSchema),
    async (c) => {
      const { id } = c.req.valid("param");
      const preview = await getReactivationPreview(createServiceCtx(c), id);
      return c.json(preview);
    },
  )
  .post("/:id/reactivate", validate("param", idParamSchema), async (c) => {
    const { id } = c.req.valid("param");
    const reactivated = await reactivateTenant(createServiceCtx(c), id);
    return c.json(reactivated);
  })
  .get("/:id/delete-preview", validate("param", idParamSchema), async (c) => {
    const { id } = c.req.valid("param");
    const preview = await getDeletePreview(createServiceCtx(c), id);
    return c.json(preview);
  })
  .delete(
    "/:id",
    validate("param", idParamSchema),
    validate("json", tenantDeleteBodySchema),
    async (c) => {
      const { id } = c.req.valid("param");
      const deleted = await deleteTenant(
        createServiceCtx(c),
        id,
        c.req.valid("json"),
        c.env.ATTACHMENTS,
      );
      return c.json(deleted);
    },
  )
  .get("/:id/members", validate("param", idParamSchema), async (c) => {
    const { id } = c.req.valid("param");
    const items = await listTenantMembers(createServiceCtx(c), id);
    return c.json(items);
  })
  .post(
    "/:id/members",
    validate("param", idParamSchema),
    validate("json", tenantMemberAddSchema),
    async (c) => {
      const { id } = c.req.valid("param");
      const member = await addTenantMember(
        createServiceCtx(c),
        id,
        c.req.valid("json"),
      );
      return c.json(member, 201);
    },
  )
  .patch(
    "/:id/members/:personnelId",
    validate("param", tenantMemberParamSchema),
    validate("json", tenantMemberUpdateSchema),
    async (c) => {
      const { id, personnelId } = c.req.valid("param");
      const member = await updateTenantMember(
        createServiceCtx(c),
        id,
        personnelId,
        c.req.valid("json"),
      );
      return c.json(member);
    },
  );
