// Route sales. Hanya definisi route, validasi (`validate`), dan pemanggilan
// service. Tidak ada logika bisnis atau pengecekan role di sini.
import { Hono } from "hono";
import { idParamSchema } from "../../shared/schemas/common";
import { mergeSchema } from "../../shared/schemas/customer";
import {
  salesPersonCreateSchema,
  salesPersonRenameSchema,
  salesSearchQuerySchema,
} from "../../shared/schemas/sales-person";
import type { AppEnv } from "../app-env";
import { validate } from "../middleware/validate";
import { createServiceCtx } from "../services/context";
import {
  findOrCreateSalesPerson,
  mergeSalesPerson,
  renameSalesPerson,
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
  })
  .patch(
    "/:id",
    validate("param", idParamSchema),
    validate("json", salesPersonRenameSchema),
    async (c) => {
      const { id } = c.req.valid("param");
      return c.json(
        await renameSalesPerson(createServiceCtx(c), id, c.req.valid("json")),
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
        await mergeSalesPerson(createServiceCtx(c), id, c.req.valid("json")),
      );
    },
  );
