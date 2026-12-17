import { Hono } from "hono";
import { ownProfileUpdateSchema } from "../../shared/schemas/personnel";
import { tenantSelectionBodySchema } from "../../shared/schemas/tenant";
import type { AppEnv } from "../app-env";
import { validate } from "../middleware/validate";
import { createServiceCtx } from "../services/context";
import { buildMe } from "../services/me";
import { getOwnProfile, updateOwnProfile } from "../services/personnel";
import { replaceTenantSelection } from "../services/tenant-selection-store";

/**
 * `GET /api/me`: actor dan flag izin untuk UI. `PUT /api/me/tenant-selection`:
 * simpan Pilihan_Tenant terakhir. `PATCH /api/me/profile`: ubah profil sendiri (GET membaca). Wajib login (di belakang `withSession`);
 * rute di bawah `/api/me` tidak membaca header `X-Tenant-Ids`.
 */
export const meRoutes = new Hono<AppEnv>()
  .get("/", (c) => c.json(buildMe(c.var.actor, c.var.tenants, c.var.org)))
  .put(
    "/tenant-selection",
    validate("json", tenantSelectionBodySchema),
    async (c) => {
      const { tenant_ids } = c.req.valid("json");
      const selected = await replaceTenantSelection(
        createServiceCtx(c),
        tenant_ids,
      );
      return c.json({ selected });
    },
  )
  .get("/profile", async (c) =>
    c.json(await getOwnProfile(createServiceCtx(c))),
  )
  .patch("/profile", validate("json", ownProfileUpdateSchema), async (c) =>
    c.json(await updateOwnProfile(createServiceCtx(c), c.req.valid("json"))),
  );
