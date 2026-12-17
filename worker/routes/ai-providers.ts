// Route provider AI (menu API, khusus admin). Hanya definisi route, validasi,
// dan pemanggilan service; cek admin ada di service.
import { Hono } from "hono";
import {
  aiProviderActiveSchema,
  aiProviderCreateSchema,
  aiProviderUpdateSchema,
} from "../../shared/schemas/ai-provider";
import { idParamSchema } from "../../shared/schemas/common";
import type { AppEnv } from "../app-env";
import { validate } from "../middleware/validate";
import {
  createAiProvider,
  deleteAiProvider,
  listAiProviders,
  setActiveAiProvider,
  testAiProvider,
  updateAiProvider,
} from "../services/ai-providers";
import { createServiceCtx } from "../services/context";

export const aiProviderRoutes = new Hono<AppEnv>()
  .get("/", async (c) => {
    return c.json(await listAiProviders(createServiceCtx(c)));
  })
  .post("/", validate("json", aiProviderCreateSchema), async (c) => {
    return c.json(
      await createAiProvider(
        createServiceCtx(c),
        c.req.valid("json"),
        c.env.AI_PROVIDER_SECRET,
      ),
      201,
    );
  })
  // Didaftarkan sebelum "/:id" supaya "active" tidak terbaca sebagai ID.
  .put("/active", validate("json", aiProviderActiveSchema), async (c) => {
    return c.json(
      await setActiveAiProvider(createServiceCtx(c), c.req.valid("json")),
    );
  })
  .patch(
    "/:id",
    validate("param", idParamSchema),
    validate("json", aiProviderUpdateSchema),
    async (c) => {
      return c.json(
        await updateAiProvider(
          createServiceCtx(c),
          c.req.valid("param").id,
          c.req.valid("json"),
          c.env.AI_PROVIDER_SECRET,
        ),
      );
    },
  )
  .delete("/:id", validate("param", idParamSchema), async (c) => {
    return c.json(
      await deleteAiProvider(createServiceCtx(c), c.req.valid("param").id),
    );
  })
  .post("/:id/test", validate("param", idParamSchema), async (c) => {
    return c.json(
      await testAiProvider(
        createServiceCtx(c),
        c.req.valid("param").id,
        c.env.AI_PROVIDER_SECRET,
      ),
    );
  });
