// Lampiran deal di R2 (bucket privat). Siapa pun yang bisa melihat project
// boleh melihat, mengunggah, dan mengunduh; menghapus hanya pengunggah atau
// admin. Semua akses berangkat dari project yang terlihat oleh actor.
// Key R2 dibuat server; nama file dari client hanya untuk tampilan.
import { and, count, desc, eq, isNull, sql } from "drizzle-orm";
import {
  ATTACHMENT_MAX_BYTES,
  ATTACHMENT_TYPES,
  cleanFileName,
  extensionOf,
  MAX_ATTACHMENTS_PER_PROJECT,
  matchesMagic,
} from "../../shared/attachments";
import type { ProjectAttachmentView } from "../../shared/types";
import { schema } from "../db/client";
import { AppError } from "../errors";
import { auditStatement, guardedAuditStatement } from "./audit";
import type { ServiceCtx } from "./context";
import { loadVisibleProject } from "./project-comments";

const { projectAttachments, personnel } = schema;
const AUDIT_ENTITY = "project_attachment";
const MAGIC_BYTES = 16;

type Row = typeof projectAttachments.$inferSelect;

function toView(
  ctx: ServiceCtx,
  row: Row,
  uploaderName: string | null,
): ProjectAttachmentView {
  return {
    id: row.id,
    file_name: row.fileName,
    content_type: row.contentType,
    size: row.size,
    uploader: {
      id: row.uploaderPersonnelId,
      full_name: uploaderName ?? "Personnel dihapus",
    },
    created_at: row.createdAt,
    can_delete:
      row.uploaderPersonnelId === ctx.actor.personnelId || ctx.actor.isAdmin,
  };
}

export async function listProjectAttachments(
  ctx: ServiceCtx,
  projectId: string,
): Promise<{ items: ProjectAttachmentView[] }> {
  await loadVisibleProject(ctx, projectId);
  const rows = await ctx.db
    .select({ row: projectAttachments, uploader: personnel.fullName })
    .from(projectAttachments)
    .leftJoin(
      personnel,
      eq(personnel.id, projectAttachments.uploaderPersonnelId),
    )
    .where(
      and(
        eq(projectAttachments.projectId, projectId),
        isNull(projectAttachments.deletedAt),
      ),
    )
    .orderBy(desc(projectAttachments.createdAt), desc(projectAttachments.id));
  return { items: rows.map((r) => toView(ctx, r.row, r.uploader)) };
}

const tooMany = () =>
  new AppError(
    "conflict",
    `Satu deal maksimal ${MAX_ATTACHMENTS_PER_PROJECT} lampiran. Hapus lampiran lama dulu.`,
  );

const invalid = (message: string) =>
  new AppError("validation", message, { file: message });

export async function uploadProjectAttachment(
  ctx: ServiceCtx,
  bucket: R2Bucket,
  projectId: string,
  file: File,
): Promise<ProjectAttachmentView> {
  const project = await loadVisibleProject(ctx, projectId);
  const fileName = cleanFileName(file.name);
  const ext = extensionOf(fileName);
  if (!fileName || !ext) {
    throw invalid(
      "Tipe file tidak didukung. Gunakan PDF, Word, Excel, PowerPoint, gambar PNG/JPG, CSV, atau TXT.",
    );
  }
  if (file.size === 0) throw invalid("File kosong.");
  if (file.size > ATTACHMENT_MAX_BYTES) {
    throw invalid("Ukuran file maksimal 10 MB.");
  }
  // Hanya awal file yang dibaca; isi lengkap dikirim ke R2 sebagai Blob
  // supaya tidak ada salinan tambahan di memori Worker.
  const head = new Uint8Array(await file.slice(0, MAGIC_BYTES).arrayBuffer());
  if (!matchesMagic(ext, head)) {
    throw invalid("Isi file tidak sesuai dengan tipenya.");
  }

  const [existing] = await ctx.db
    .select({ n: count() })
    .from(projectAttachments)
    .where(
      and(
        eq(projectAttachments.projectId, projectId),
        isNull(projectAttachments.deletedAt),
      ),
    );
  if ((existing?.n ?? 0) >= MAX_ATTACHMENTS_PER_PROJECT) {
    throw tooMany();
  }

  const id = crypto.randomUUID();
  const row: Row = {
    id,
    projectId,
    uploaderPersonnelId: ctx.actor.personnelId,
    fileName,
    contentType: ATTACHMENT_TYPES[ext].mime,
    size: file.size,
    storageKey: `projects/${projectId}/${id}`,
    createdAt: ctx.now,
    deletedAt: null,
  };
  await bucket.put(row.storageKey, file, {
    httpMetadata: { contentType: row.contentType },
  });
  // Batas per deal dicek lagi di dalam INSERT supaya unggahan bersamaan tidak
  // bisa melewatinya (cek di atas hanya untuk pesan cepat).
  const underLimit = sql`(SELECT count(*) FROM project_attachments WHERE project_id = ${projectId} AND deleted_at IS NULL) < ${MAX_ATTACHMENTS_PER_PROJECT}`;
  let inserted = 0;
  try {
    const [result] = await ctx.db.batch([
      // Kolom mengikuti urutan definisi tabel (insert...select Drizzle).
      ctx.db
        .insert(projectAttachments)
        .select(
          sql`SELECT ${row.id}, ${row.projectId}, ${row.uploaderPersonnelId}, ${row.fileName}, ${row.contentType}, ${row.size}, ${row.storageKey}, ${row.createdAt}, NULL WHERE ${underLimit}`,
        ),
      guardedAuditStatement(
        ctx,
        project.tenantId,
        AUDIT_ENTITY,
        id,
        "create",
        {
          after: {
            project_id: projectId,
            file_name: row.fileName,
            size: row.size,
            content_type: row.contentType,
          },
        },
        sql`EXISTS (SELECT 1 FROM project_attachments WHERE id = ${id})`,
      ),
    ]);
    inserted = (result as { meta?: { changes?: number } }).meta?.changes ?? 0;
  } catch (error) {
    // Data tidak tersimpan: jangan tinggalkan file yatim di R2.
    await bucket.delete(row.storageKey).catch(() => undefined);
    throw error;
  }
  if (inserted === 0) {
    await bucket.delete(row.storageKey).catch(() => undefined);
    throw tooMany();
  }
  const [uploader] = await ctx.db
    .select({ name: personnel.fullName })
    .from(personnel)
    .where(eq(personnel.id, ctx.actor.personnelId))
    .limit(1);
  return toView(ctx, row, uploader?.name ?? null);
}

async function loadAttachment(
  ctx: ServiceCtx,
  projectId: string,
  attachmentId: string,
): Promise<{ row: Row; tenantId: string }> {
  const project = await loadVisibleProject(ctx, projectId);
  const [row] = await ctx.db
    .select()
    .from(projectAttachments)
    .where(
      and(
        eq(projectAttachments.id, attachmentId),
        eq(projectAttachments.projectId, projectId),
        isNull(projectAttachments.deletedAt),
      ),
    )
    .limit(1);
  if (!row) throw new AppError("not_found", "Lampiran tidak ditemukan.");
  return { row, tenantId: project.tenantId };
}

export async function getProjectAttachmentFile(
  ctx: ServiceCtx,
  bucket: R2Bucket,
  projectId: string,
  attachmentId: string,
): Promise<{ body: ReadableStream; row: Row }> {
  const { row } = await loadAttachment(ctx, projectId, attachmentId);
  const object = await bucket.get(row.storageKey);
  if (!object) {
    console.log(
      JSON.stringify({
        level: "error",
        event: "attachment_object_missing",
        attachmentId,
      }),
    );
    throw new AppError("not_found", "File lampiran tidak ditemukan.");
  }
  return { body: object.body, row };
}

export async function deleteProjectAttachment(
  ctx: ServiceCtx,
  bucket: R2Bucket,
  projectId: string,
  attachmentId: string,
): Promise<{ id: string }> {
  const { row, tenantId } = await loadAttachment(ctx, projectId, attachmentId);
  if (row.uploaderPersonnelId !== ctx.actor.personnelId && !ctx.actor.isAdmin) {
    throw new AppError(
      "forbidden",
      "Hanya pengunggah atau admin yang bisa menghapus lampiran ini.",
    );
  }
  await ctx.db.batch([
    ctx.db
      .update(projectAttachments)
      .set({ deletedAt: ctx.now })
      .where(eq(projectAttachments.id, attachmentId)),
    auditStatement(ctx, tenantId, AUDIT_ENTITY, attachmentId, "delete", {
      snapshot: {
        project_id: projectId,
        file_name: row.fileName,
        size: row.size,
        uploader_id: row.uploaderPersonnelId,
      },
    }),
  ]);
  try {
    await bucket.delete(row.storageKey);
  } catch {
    // Baris sudah terhapus; file yatim hanya memakan ruang, tidak terlihat.
    console.log(
      JSON.stringify({
        level: "warn",
        event: "attachment_object_delete_failed",
        attachmentId,
      }),
    );
  }
  return { id: attachmentId };
}
