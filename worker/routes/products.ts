// Route produk. Hanya definisi route, validasi (`validate`), dan pemanggilan
// service. Tidak ada logika bisnis atau pengecekan role di sini.
import { Hono } from "hono";
import { idParamSchema } from "../../shared/schemas/common";
import {
  productCreateSchema,
  productListQuerySchema,
  productUpdateSchema,
} from "../../shared/schemas/product";
import type { AppEnv } from "../app-env";
import { validate } from "../middleware/validate";
import { createServiceCtx } from "../services/context";
import {
  createProduct,
  deleteProduct,
  listProductNameSuggestions,
  listProducts,
  updateProduct,
} from "../services/products";

export const productRoutes = new Hono<AppEnv>()
  .get("/", validate("query", productListQuerySchema), async (c) => {
    const { active, tenant_id: tenantId } = c.req.valid("query");
    const items = await listProducts(createServiceCtx(c), {
      activeOnly: active,
      tenantId,
    });
    return c.json(items);
  })
  .get("/suggestions", async (c) => {
    const items = await listProductNameSuggestions(createServiceCtx(c));
    return c.json(items);
  })
  .post("/", validate("json", productCreateSchema), async (c) => {
    const created = await createProduct(
      createServiceCtx(c),
      c.req.valid("json"),
    );
    return c.json(created, 201);
  })
  .patch(
    "/:id",
    validate("param", idParamSchema),
    validate("json", productUpdateSchema),
    async (c) => {
      const { id } = c.req.valid("param");
      const updated = await updateProduct(
        createServiceCtx(c),
        id,
        c.req.valid("json"),
      );
      return c.json(updated);
    },
  )
  .delete("/:id", validate("param", idParamSchema), async (c) => {
    const { id } = c.req.valid("param");
    const deleted = await deleteProduct(createServiceCtx(c), id);
    return c.json(deleted);
  });
