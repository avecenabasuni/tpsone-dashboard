// Route project. Hanya definisi route, validasi (`validate`), dan pemanggilan
// service. Tidak ada logika bisnis atau pengecekan role di sini.
import { Hono } from "hono";
import { idParamSchema } from "../../shared/schemas/common";
import {
  linkCandidatesQuerySchema,
  projectCreateSchema,
  projectLeaveSchema,
  projectListQuerySchema,
  projectUpdateSchema,
} from "../../shared/schemas/project";
import type { AppEnv } from "../app-env";
import { validate } from "../middleware/validate";
import { createServiceCtx } from "../services/context";
import {
  createProject,
  deleteProject,
  getProject,
  leaveSharedProject,
  listLinkCandidates,
  listProjects,
  updateProject,
} from "../services/projects";
import { stageRoutes } from "./stages";

export const projectRoutes = new Hono<AppEnv>()
  .get("/", validate("query", projectListQuerySchema), async (c) => {
    return c.json(
      await listProjects(createServiceCtx(c), c.req.valid("query")),
    );
  })
  // Didaftarkan sebelum "/:id" supaya tidak terbaca sebagai ID project.
  .get(
    "/link-candidates",
    validate("query", linkCandidatesQuerySchema),
    async (c) => {
      return c.json(
        await listLinkCandidates(createServiceCtx(c), c.req.valid("query")),
      );
    },
  )
  .post("/", validate("json", projectCreateSchema), async (c) => {
    const created = await createProject(
      createServiceCtx(c),
      c.req.valid("json"),
    );
    // Bergabung ke deal yang sudah ada: tidak ada resource baru.
    return c.json(created, created.joined ? 200 : 201);
  })
  .get("/:id", validate("param", idParamSchema), async (c) => {
    const { id } = c.req.valid("param");
    return c.json(await getProject(createServiceCtx(c), id));
  })
  .patch(
    "/:id",
    validate("param", idParamSchema),
    validate("json", projectUpdateSchema),
    async (c) => {
      const { id } = c.req.valid("param");
      return c.json(
        await updateProject(createServiceCtx(c), id, c.req.valid("json")),
      );
    },
  )
  .delete("/:id", validate("param", idParamSchema), async (c) => {
    const { id } = c.req.valid("param");
    return c.json(await deleteProject(createServiceCtx(c), id));
  })
  .post(
    "/:id/leave",
    validate("param", idParamSchema),
    validate("json", projectLeaveSchema),
    async (c) => {
      const { id } = c.req.valid("param");
      return c.json(
        await leaveSharedProject(createServiceCtx(c), id, c.req.valid("json")),
        201,
      );
    },
  )
  // Stage dimount berantai supaya tipenya ikut ke `AppType` (client RPC).
  .route("/:id/stages", stageRoutes);
