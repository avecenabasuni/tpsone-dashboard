// Service kotak saran (Task 13.6, design.md "Kotak saran").
//
// Aturan:
// - Semua personnel login boleh mengirim saran. Pengirim selalu actor session.
// - Daftar saran dan perubahan status hanya untuk admin (`canManageSuggestions`).
// - Tidak ada hapus dan tidak ada edit isi.
// - Setiap penulisan memakai `auditStatement` dalam satu `db.batch()`.
import { and, desc, eq, type SQL } from "drizzle-orm";
import {
  SUGGESTION_LIST_LIMIT,
  type SuggestionCreateInput,
  type SuggestionListQuery,
  type SuggestionStatusUpdateInput,
} from "../../shared/schemas/suggestion";
import type { Actor, SuggestionView } from "../../shared/types";
import { type Db, schema } from "../db/client";
import { AppError } from "../errors";
import { canManageSuggestions } from "../policy";
import { auditStatement } from "./audit";
import type { ServiceCtx } from "./context";

const { personnel, suggestions } = schema;

const AUDIT_ENTITY = "suggestion";

function assertCanManageSuggestions(actor: Actor): void {
  if (!canManageSuggestions(actor)) {
    throw new AppError(
      "forbidden",
      "Hanya admin yang dapat melihat dan mengelola saran.",
    );
  }
}

function selectSuggestions(db: Db) {
  return db
    .select({
      suggestion: suggestions,
      fullName: personnel.fullName,
      shortName: personnel.shortName,
    })
    .from(suggestions)
    .innerJoin(personnel, eq(personnel.id, suggestions.personnelId));
}

type SuggestionRow = Awaited<ReturnType<typeof selectSuggestions>>[number];

function toView({
  suggestion,
  fullName,
  shortName,
}: SuggestionRow): SuggestionView {
  return {
    id: suggestion.id,
    title: suggestion.title,
    body: suggestion.body,
    status: suggestion.status,
    author: {
      id: suggestion.personnelId,
      full_name: fullName,
      short_name: shortName,
    },
    created_at: suggestion.createdAt,
    updated_at: suggestion.updatedAt,
  };
}

async function loadView(db: Db, id: string): Promise<SuggestionView> {
  const [row] = await selectSuggestions(db)
    .where(eq(suggestions.id, id))
    .limit(1);
  if (!row) {
    throw new AppError("not_found", "Saran tidak ditemukan.");
  }
  return toView(row);
}

/** Mengirim saran. Pengirim = actor session, status awal `new`. */
export async function createSuggestion(
  ctx: ServiceCtx,
  input: SuggestionCreateInput,
): Promise<{ id: string }> {
  const id = crypto.randomUUID();
  await ctx.db.batch([
    ctx.db.insert(suggestions).values({
      id,
      personnelId: ctx.actor.personnelId,
      title: input.title,
      body: input.body,
      status: "new",
      createdAt: ctx.now,
      updatedAt: ctx.now,
    }),
    auditStatement(ctx, AUDIT_ENTITY, id, "create", {
      after: { title: input.title, status: "new" },
    }),
  ]);
  // Pengirim bukan admin tidak boleh membaca daftar saran, jadi balasan
  // cukup id-nya.
  return { id };
}

/** Daftar saran (admin), terbaru dulu, dengan filter status opsional. */
export async function listSuggestions(
  ctx: ServiceCtx,
  query: SuggestionListQuery,
): Promise<SuggestionView[]> {
  assertCanManageSuggestions(ctx.actor);
  const filters: SQL[] = [];
  if (query.status) {
    filters.push(eq(suggestions.status, query.status));
  }
  const rows = await selectSuggestions(ctx.db)
    .where(filters.length > 0 ? and(...filters) : undefined)
    .orderBy(desc(suggestions.createdAt), desc(suggestions.id))
    .limit(SUGGESTION_LIST_LIMIT);
  return rows.map(toView);
}

/** Mengubah status saran (admin). Status yang sama tidak ditulis ulang. */
export async function updateSuggestionStatus(
  ctx: ServiceCtx,
  id: string,
  input: SuggestionStatusUpdateInput,
): Promise<SuggestionView> {
  assertCanManageSuggestions(ctx.actor);
  const current = await ctx.db.query.suggestions.findFirst({
    where: eq(suggestions.id, id),
  });
  if (!current) {
    throw new AppError("not_found", "Saran tidak ditemukan.");
  }
  if (current.status !== input.status) {
    await ctx.db.batch([
      ctx.db
        .update(suggestions)
        .set({
          status: input.status,
          statusUpdatedBy: ctx.actor.personnelId,
          updatedAt: ctx.now,
        })
        .where(eq(suggestions.id, id)),
      auditStatement(ctx, AUDIT_ENTITY, id, "update", {
        before: { status: current.status },
        after: { status: input.status },
      }),
    ]);
  }
  return loadView(ctx.db, id);
}
