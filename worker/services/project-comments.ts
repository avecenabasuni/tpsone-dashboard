// Komentar deal. Siapa pun yang bisa melihat project boleh membaca dan menulis
// komentar; mengubah hanya penulisnya, menghapus penulis atau admin. Setiap
// akses dimulai dari project yang terlihat oleh actor (projectVisible), jadi
// ID project/komentar dari client tidak membuka data tim lain.
import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";
import {
  MAX_MENTIONS,
  mentionIds,
  type ProjectCommentInput,
} from "../../shared/schemas/project-comment";
import type { ProjectCommentView } from "../../shared/types";
import { D1_MAX_BOUND_PARAMS } from "../db/bulk";
import { schema } from "../db/client";
import { AppError } from "../errors";
import { auditStatement } from "./audit";
import type { ServiceCtx } from "./context";
import {
  activeMembersOf,
  hideAdminsFromNonAdmin,
  projectVisible,
} from "./tenant-scope";

const { projectComments, projects, personnel } = schema;
const AUDIT_ENTITY = "project_comment";
const LIST_LIMIT = 500;

type CommentRow = typeof projectComments.$inferSelect;

/** Project aktif yang terlihat oleh actor, atau 404. */
export async function loadVisibleProject(
  ctx: ServiceCtx,
  projectId: string,
): Promise<{ id: string; tenantId: string }> {
  const [row] = await ctx.db
    .select({ id: projects.id, tenantId: projects.tenantId })
    .from(projects)
    .where(
      and(
        eq(projects.id, projectId),
        isNull(projects.deletedAt),
        projectVisible(ctx, projects.id),
      ),
    )
    .limit(1);
  if (!row) throw new AppError("not_found", "Project tidak ditemukan.");
  return row;
}

function parseMentions(json: string): string[] {
  try {
    const value: unknown = JSON.parse(json);
    return Array.isArray(value)
      ? value.filter((v): v is string => typeof v === "string")
      : [];
  } catch {
    return [];
  }
}

async function personnelNames(
  ctx: ServiceCtx,
  ids: readonly string[],
): Promise<Map<string, { full_name: string; short_name: string }>> {
  const names = new Map<string, { full_name: string; short_name: string }>();
  const unique = [...new Set(ids)];
  for (let i = 0; i < unique.length; i += D1_MAX_BOUND_PARAMS - 10) {
    const chunk = unique.slice(i, i + D1_MAX_BOUND_PARAMS - 10);
    const rows = await ctx.db
      .select({
        id: personnel.id,
        fullName: personnel.fullName,
        shortName: personnel.shortName,
      })
      .from(personnel)
      .where(inArray(personnel.id, chunk));
    for (const row of rows) {
      names.set(row.id, { full_name: row.fullName, short_name: row.shortName });
    }
  }
  return names;
}

function toView(
  ctx: ServiceCtx,
  row: CommentRow,
  names: Map<string, { full_name: string; short_name: string }>,
): ProjectCommentView {
  const author = names.get(row.authorPersonnelId);
  const own = row.authorPersonnelId === ctx.actor.personnelId;
  return {
    id: row.id,
    body: row.body,
    author: {
      id: row.authorPersonnelId,
      full_name: author?.full_name ?? "Personnel dihapus",
      short_name: author?.short_name ?? "?",
    },
    mentions: parseMentions(row.mentionsJson).flatMap((id) => {
      const name = names.get(id);
      return name ? [{ id, full_name: name.full_name }] : [];
    }),
    created_at: row.createdAt,
    edited: row.updatedAt > row.createdAt,
    can_edit: own,
    can_delete: own || ctx.actor.isAdmin,
  };
}

/** Mention valid: maksimal MAX_MENTIONS, semuanya personnel aktif. */
async function validMentions(ctx: ServiceCtx, body: string): Promise<string[]> {
  const ids = mentionIds(body);
  if (ids.length > MAX_MENTIONS) {
    throw new AppError(
      "validation",
      `Maksimal ${MAX_MENTIONS} orang bisa disebut dalam satu komentar.`,
      { body: `Maksimal ${MAX_MENTIONS} mention.` },
    );
  }
  if (ids.length === 0) return ids;
  const rows = await ctx.db
    .select({ id: personnel.id })
    .from(personnel)
    .where(
      and(
        inArray(personnel.id, ids),
        eq(personnel.active, true),
        // Sama dengan daftar di picker: anggota aktif tim yang bisa diakses
        // actor, tanpa admin tersembunyi.
        sql`${personnel.id} IN ${activeMembersOf(ctx.tenants.access.map((t) => t.id))}`,
        hideAdminsFromNonAdmin(ctx, personnel.id),
      ),
    );
  if (rows.length !== ids.length) {
    throw new AppError("validation", "Orang yang disebut tidak ditemukan.", {
      body: "Orang yang disebut tidak ditemukan atau sudah nonaktif.",
    });
  }
  return ids;
}

export async function listProjectComments(
  ctx: ServiceCtx,
  projectId: string,
): Promise<{ items: ProjectCommentView[] }> {
  await loadVisibleProject(ctx, projectId);
  const rows = await ctx.db
    .select()
    .from(projectComments)
    .where(
      and(
        eq(projectComments.projectId, projectId),
        isNull(projectComments.deletedAt),
      ),
    )
    .orderBy(asc(projectComments.createdAt), asc(projectComments.id))
    .limit(LIST_LIMIT);
  const names = await personnelNames(
    ctx,
    rows.flatMap((row) => [
      row.authorPersonnelId,
      ...parseMentions(row.mentionsJson),
    ]),
  );
  return { items: rows.map((row) => toView(ctx, row, names)) };
}

export async function createProjectComment(
  ctx: ServiceCtx,
  projectId: string,
  input: ProjectCommentInput,
): Promise<ProjectCommentView> {
  const project = await loadVisibleProject(ctx, projectId);
  const mentions = await validMentions(ctx, input.body);
  const row: CommentRow = {
    id: crypto.randomUUID(),
    projectId,
    authorPersonnelId: ctx.actor.personnelId,
    body: input.body,
    mentionsJson: JSON.stringify(mentions),
    createdAt: ctx.now,
    updatedAt: ctx.now,
    deletedAt: null,
  };
  await ctx.db.batch([
    ctx.db.insert(projectComments).values(row),
    auditStatement(ctx, project.tenantId, AUDIT_ENTITY, row.id, "create", {
      after: { project_id: projectId, body: row.body, mentions },
    }),
  ]);
  const names = await personnelNames(ctx, [row.authorPersonnelId, ...mentions]);
  return toView(ctx, row, names);
}

async function loadComment(
  ctx: ServiceCtx,
  projectId: string,
  commentId: string,
): Promise<{ row: CommentRow; tenantId: string }> {
  const project = await loadVisibleProject(ctx, projectId);
  const [row] = await ctx.db
    .select()
    .from(projectComments)
    .where(
      and(
        eq(projectComments.id, commentId),
        eq(projectComments.projectId, projectId),
        isNull(projectComments.deletedAt),
      ),
    )
    .limit(1);
  if (!row) throw new AppError("not_found", "Komentar tidak ditemukan.");
  return { row, tenantId: project.tenantId };
}

export async function updateProjectComment(
  ctx: ServiceCtx,
  projectId: string,
  commentId: string,
  input: ProjectCommentInput,
): Promise<ProjectCommentView> {
  const { row, tenantId } = await loadComment(ctx, projectId, commentId);
  if (row.authorPersonnelId !== ctx.actor.personnelId) {
    throw new AppError(
      "forbidden",
      "Hanya penulis yang bisa mengubah komentar ini.",
    );
  }
  const mentions = await validMentions(ctx, input.body);
  const next: CommentRow = {
    ...row,
    body: input.body,
    mentionsJson: JSON.stringify(mentions),
    updatedAt: Math.max(ctx.now, row.createdAt + 1),
  };
  await ctx.db.batch([
    ctx.db
      .update(projectComments)
      .set({
        body: next.body,
        mentionsJson: next.mentionsJson,
        updatedAt: next.updatedAt,
      })
      .where(eq(projectComments.id, commentId)),
    auditStatement(ctx, tenantId, AUDIT_ENTITY, commentId, "update", {
      before: { body: row.body },
      after: { body: next.body, mentions },
      project_id: projectId,
    }),
  ]);
  const names = await personnelNames(ctx, [row.authorPersonnelId, ...mentions]);
  return toView(ctx, next, names);
}

export async function deleteProjectComment(
  ctx: ServiceCtx,
  projectId: string,
  commentId: string,
): Promise<{ id: string }> {
  const { row, tenantId } = await loadComment(ctx, projectId, commentId);
  if (row.authorPersonnelId !== ctx.actor.personnelId && !ctx.actor.isAdmin) {
    throw new AppError(
      "forbidden",
      "Hanya penulis atau admin yang bisa menghapus komentar ini.",
    );
  }
  await ctx.db.batch([
    ctx.db
      .update(projectComments)
      .set({ deletedAt: ctx.now })
      .where(eq(projectComments.id, commentId)),
    auditStatement(ctx, tenantId, AUDIT_ENTITY, commentId, "delete", {
      snapshot: {
        project_id: projectId,
        author_id: row.authorPersonnelId,
        body: row.body,
      },
    }),
  ]);
  return { id: commentId };
}
