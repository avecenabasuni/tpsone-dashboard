// Route training dan sertifikasi. Hanya definisi route, validasi (`validate`),
// dan pemanggilan service. Tidak ada logika bisnis atau pengecekan role di sini.
import { Hono } from "hono";
import {
  CERTIFICATION_LIST_LIMIT,
  certificationCreateSchema,
  certificationListQuerySchema,
  certificationUpdateSchema,
} from "../../shared/schemas/certification";
import { idParamSchema } from "../../shared/schemas/common";
import type { AppEnv } from "../app-env";
import { validate } from "../middleware/validate";
import {
  createCertification,
  deleteCertification,
  listCertifications,
  listIssuers,
  updateCertification,
} from "../services/certifications";
import { createServiceCtx } from "../services/context";

export const certificationRoutes = new Hono<AppEnv>()
  .get("/", validate("query", certificationListQuerySchema), async (c) => {
    const items = await listCertifications(
      createServiceCtx(c),
      c.req.valid("query"),
      CERTIFICATION_LIST_LIMIT + 1,
    );
    return c.json({
      items: items.slice(0, CERTIFICATION_LIST_LIMIT),
      has_more: items.length > CERTIFICATION_LIST_LIMIT,
    });
  })
  .get("/issuers", async (c) => {
    return c.json(await listIssuers(createServiceCtx(c)));
  })
  .post("/", validate("json", certificationCreateSchema), async (c) => {
    const created = await createCertification(
      createServiceCtx(c),
      c.req.valid("json"),
    );
    return c.json(created, 201);
  })
  .patch(
    "/:id",
    validate("param", idParamSchema),
    validate("json", certificationUpdateSchema),
    async (c) => {
      const { id } = c.req.valid("param");
      return c.json(
        await updateCertification(createServiceCtx(c), id, c.req.valid("json")),
      );
    },
  )
  .delete("/:id", validate("param", idParamSchema), async (c) => {
    const { id } = c.req.valid("param");
    return c.json(await deleteCertification(createServiceCtx(c), id));
  });
