// Route divisi penjualan. Hanya definisi route, validasi (`validate`), dan
// pemanggilan service. Tidak ada logika bisnis atau pengecekan role di sini.
import { Hono } from "hono";
import { idParamSchema } from "../../shared/schemas/common";
import {
  divisionCreateSchema,
  divisionUpdateSchema,
} from "../../shared/schemas/division";
import type { AppEnv } from "../app-env";
import { validate } from "../middleware/validate";
import { createServiceCtx } from "../services/context";
import {
  createDivision,
  listDivisions,
  updateDivision,
} from "../services/divisions";

export const divisionRoutes = new Hono<AppEnv>()
  .get("/", async (c) => {
    const items = await listDivisions(createServiceCtx(c));
    return c.json(items);
  })
  .post("/", validate("json", divisionCreateSchema), async (c) => {
    const created = await createDivision(
      createServiceCtx(c),
      c.req.valid("json"),
    );
    return c.json(created, 201);
  })
  .patch(
    "/:id",
    validate("param", idParamSchema),
    validate("json", divisionUpdateSchema),
    async (c) => {
      const { id } = c.req.valid("param");
      const updated = await updateDivision(
        createServiceCtx(c),
        id,
        c.req.valid("json"),
      );
      return c.json(updated);
    },
  );
