// Route stage project. Di-mount di `/api/projects/:id/stages`. Hanya definisi
// route, validasi (`validate`), dan pemanggilan service.
import { Hono } from "hono";
import { idParamSchema } from "../../shared/schemas/common";
import {
  stageCreateSchema,
  stageDateUpdateSchema,
  stageParamSchema,
} from "../../shared/schemas/stage";
import type { AppEnv } from "../app-env";
import { validate } from "../middleware/validate";
import { createServiceCtx } from "../services/context";
import { addStage, deleteStage, updateStageDate } from "../services/stages";

export const stageRoutes = new Hono<AppEnv>()
  .post(
    "/",
    validate("param", idParamSchema),
    validate("json", stageCreateSchema),
    async (c) => {
      const { id } = c.req.valid("param");
      const project = await addStage(
        createServiceCtx(c),
        id,
        c.req.valid("json"),
      );
      return c.json(project, 201);
    },
  )
  .patch(
    "/:stageId",
    validate("param", stageParamSchema),
    validate("json", stageDateUpdateSchema),
    async (c) => {
      const { id, stageId } = c.req.valid("param");
      return c.json(
        await updateStageDate(
          createServiceCtx(c),
          id,
          stageId,
          c.req.valid("json"),
        ),
      );
    },
  )
  .delete("/:stageId", validate("param", stageParamSchema), async (c) => {
    const { id, stageId } = c.req.valid("param");
    return c.json(await deleteStage(createServiceCtx(c), id, stageId));
  });
