// Route project. Hanya definisi route, validasi (`validate`), dan pemanggilan
// service. Tidak ada logika bisnis atau pengecekan role di sini.

import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { ATTACHMENT_MAX_BYTES } from "../../shared/attachments";
import { idParamSchema } from "../../shared/schemas/common";
import {
  linkCandidatesQuerySchema,
  projectCreateSchema,
  projectLeaveSchema,
  projectListQuerySchema,
  projectUpdateSchema,
} from "../../shared/schemas/project";
import { projectAttachmentParamSchema } from "../../shared/schemas/project-attachment";
import {
  projectCommentCreateSchema,
  projectCommentParamSchema,
  projectCommentUpdateSchema,
} from "../../shared/schemas/project-comment";
import {
  importCommitSchema,
  importPreviewSchema,
} from "../../shared/schemas/project-import";
import { projectBulkUpdateSchema } from "../../shared/schemas/saved-views";
import type { AppEnv } from "../app-env";
import { AppError } from "../errors";
import { validate } from "../middleware/validate";
import { createServiceCtx } from "../services/context";
import {
  deleteProjectAttachment,
  getProjectAttachmentFile,
  listProjectAttachments,
  uploadProjectAttachment,
} from "../services/project-attachments";
import {
  createProjectComment,
  deleteProjectComment,
  listProjectComments,
  loadVisibleProject,
  updateProjectComment,
} from "../services/project-comments";
import { getProjectHistory } from "../services/project-history";
import { commitImport, previewImport } from "../services/project-import";
import {
  bulkUpdateProjects,
  createProject,
  deleteProject,
  getProject,
  leaveSharedProject,
  listLinkCandidates,
  listProjects,
  updateProject,
} from "../services/projects";
import { stageRoutes } from "./stages";

/** Ruang untuk header multipart di luar isi file. */
const UPLOAD_OVERHEAD_BYTES = 64 * 1024;

/** Header unduhan: nama ASCII aman + nama asli (RFC 5987). */
function contentDisposition(fileName: string): string {
  const ascii = fileName.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_");
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(fileName)}`;
}

export const projectRoutes = new Hono<AppEnv>()
  .get("/", validate("query", projectListQuerySchema), async (c) => {
    return c.json(
      await listProjects(createServiceCtx(c), c.req.valid("query")),
    );
  })
  // Import XLSX/CSV: pratinjau (tanpa menulis) lalu simpan per potongan.
  .post("/bulk", validate("json", projectBulkUpdateSchema), async (c) =>
    c.json(await bulkUpdateProjects(createServiceCtx(c), c.req.valid("json"))),
  )
  .post("/import/preview", validate("json", importPreviewSchema), async (c) => {
    return c.json(
      await previewImport(createServiceCtx(c), c.req.valid("json")),
    );
  })
  .post("/import/commit", validate("json", importCommitSchema), async (c) => {
    return c.json(await commitImport(createServiceCtx(c), c.req.valid("json")));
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
  .get("/:id/history", validate("param", idParamSchema), async (c) => {
    const { id } = c.req.valid("param");
    return c.json(await getProjectHistory(createServiceCtx(c), id));
  })
  .get("/:id/comments", validate("param", idParamSchema), async (c) => {
    const { id } = c.req.valid("param");
    return c.json(await listProjectComments(createServiceCtx(c), id));
  })
  .post(
    "/:id/comments",
    validate("param", idParamSchema),
    validate("json", projectCommentCreateSchema),
    async (c) => {
      const { id } = c.req.valid("param");
      return c.json(
        await createProjectComment(
          createServiceCtx(c),
          id,
          c.req.valid("json"),
        ),
        201,
      );
    },
  )
  .patch(
    "/:id/comments/:commentId",
    validate("param", projectCommentParamSchema),
    validate("json", projectCommentUpdateSchema),
    async (c) => {
      const { id, commentId } = c.req.valid("param");
      return c.json(
        await updateProjectComment(
          createServiceCtx(c),
          id,
          commentId,
          c.req.valid("json"),
        ),
      );
    },
  )
  .delete(
    "/:id/comments/:commentId",
    validate("param", projectCommentParamSchema),
    async (c) => {
      const { id, commentId } = c.req.valid("param");
      return c.json(
        await deleteProjectComment(createServiceCtx(c), id, commentId),
      );
    },
  )
  .get("/:id/attachments", validate("param", idParamSchema), async (c) => {
    const { id } = c.req.valid("param");
    return c.json(await listProjectAttachments(createServiceCtx(c), id));
  })
  .post(
    "/:id/attachments",
    validate("param", idParamSchema),
    // Akses project dicek sebelum body dibaca, supaya unggahan besar ke
    // project yang tidak terlihat langsung ditolak.
    async (c, next) => {
      await loadVisibleProject(createServiceCtx(c), c.req.valid("param").id);
      await next();
    },
    // Menghitung byte stream (juga untuk body chunked tanpa Content-Length).
    bodyLimit({
      maxSize: ATTACHMENT_MAX_BYTES + UPLOAD_OVERHEAD_BYTES,
      onError: () => {
        throw new AppError("validation", "Ukuran file maksimal 10 MB.", {
          file: "Ukuran file maksimal 10 MB.",
        });
      },
    }),
    async (c) => {
      const { id } = c.req.valid("param");
      const body = await c.req.parseBody();
      const file = body.file;
      if (!(file instanceof File)) {
        throw new AppError("validation", "Pilih file untuk diunggah.", {
          file: "Pilih file untuk diunggah.",
        });
      }
      return c.json(
        await uploadProjectAttachment(
          createServiceCtx(c),
          c.env.ATTACHMENTS,
          id,
          file,
        ),
        201,
      );
    },
  )
  .get(
    "/:id/attachments/:attachmentId/download",
    validate("param", projectAttachmentParamSchema),
    async (c) => {
      const { id, attachmentId } = c.req.valid("param");
      const { body, row } = await getProjectAttachmentFile(
        createServiceCtx(c),
        c.env.ATTACHMENTS,
        id,
        attachmentId,
      );
      return new Response(body, {
        headers: {
          "Content-Type": row.contentType,
          "Content-Length": String(row.size),
          "Content-Disposition": contentDisposition(row.fileName),
          "X-Content-Type-Options": "nosniff",
          "Content-Security-Policy": "sandbox; default-src 'none'",
          "Cache-Control": "private, no-store",
        },
      });
    },
  )
  .delete(
    "/:id/attachments/:attachmentId",
    validate("param", projectAttachmentParamSchema),
    async (c) => {
      const { id, attachmentId } = c.req.valid("param");
      return c.json(
        await deleteProjectAttachment(
          createServiceCtx(c),
          c.env.ATTACHMENTS,
          id,
          attachmentId,
        ),
      );
    },
  )
  // Stage dimount berantai supaya tipenya ikut ke `AppType` (client RPC).
  .route("/:id/stages", stageRoutes);
