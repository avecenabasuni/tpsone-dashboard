// Route import pintar dari Google. Semua data milik actor sendiri; service
// yang membatasi ke personnel actor.
import { Hono } from "hono";
import { idParamSchema } from "../../shared/schemas/common";
import {
  importCandidateUpdateSchema,
  importIdsSchema,
  importIgnoreSchema,
  importScanSchema,
} from "../../shared/schemas/google-import";
import type { AppEnv } from "../app-env";
import { validate } from "../middleware/validate";
import { createServiceCtx } from "../services/context";
import {
  commitImportCandidates,
  getImportBatch,
  ignoreImportSource,
  listImportBatches,
  scanGoogle,
  skipImportCandidates,
  updateImportCandidate,
} from "../services/google-import";

export const googleImportRoutes = new Hono<AppEnv>()
  .post("/scan", validate("json", importScanSchema), async (c) =>
    c.json(await scanGoogle(createServiceCtx(c), c.env, c.req.valid("json"))),
  )
  .get("/batches", async (c) =>
    c.json(await listImportBatches(createServiceCtx(c))),
  )
  .get("/batches/:id", validate("param", idParamSchema), async (c) =>
    c.json(await getImportBatch(createServiceCtx(c), c.req.valid("param").id)),
  )
  .patch(
    "/candidates/:id",
    validate("param", idParamSchema),
    validate("json", importCandidateUpdateSchema),
    async (c) =>
      c.json(
        await updateImportCandidate(
          createServiceCtx(c),
          c.req.valid("param").id,
          c.req.valid("json"),
        ),
      ),
  )
  .post("/commit", validate("json", importIdsSchema), async (c) =>
    c.json(
      await commitImportCandidates(
        createServiceCtx(c),
        c.req.valid("json").ids,
      ),
    ),
  )
  .post("/skip", validate("json", importIdsSchema), async (c) =>
    c.json(
      await skipImportCandidates(createServiceCtx(c), c.req.valid("json").ids),
    ),
  )
  .post("/ignore", validate("json", importIgnoreSchema), async (c) => {
    const { candidate_id, kind } = c.req.valid("json");
    return c.json(
      await ignoreImportSource(createServiceCtx(c), candidate_id, kind),
    );
  });
