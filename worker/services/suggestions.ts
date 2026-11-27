// Service kotak saran (Task 13.6, design.md "Kotak saran").
//
// Aturan:
// - Semua personnel login boleh mengirim saran. Pengirim selalu actor session.
// - Daftar saran dan perubahan status hanya untuk admin (`canManageSuggestions`).
// - Daftar saran yang sudah diterapkan (judul dan versi saja) boleh dibaca semua login, untuk halaman Changelog.
// - Tidak ada hapus dan tidak ada edit isi.
// - Setiap penulisan memakai `auditStatement` dalam satu `db.batch()`.
import { and, desc, eq, isNotNull, type SQL } from "drizzle-orm";
import {
  SUGGESTION_LIST_LIMIT,
  type SuggestionCreateInput,
  type SuggestionListQuery,
  type SuggestionStatusUpdateInput,
} from "../../shared/schemas/suggestion";
import type {
  Actor,
  ImplementedSuggestionView,
  SuggestionView,
} from "../../shared/types";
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
    implemented_version: suggestion.implementedVersion,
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
    auditStatement(ctx, null, AUDIT_ENTITY, id, "create", {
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

/** Mengubah status saran (admin). Status dan versi yang sama tidak ditulis ulang. */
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
  const nextVersion =
    input.status === "implemented" ? (input.implemented_version ?? null) : null;
  if (
    current.status !== input.status ||
    current.implementedVersion !== nextVersion
  ) {
    await ctx.db.batch([
      ctx.db
        .update(suggestions)
        .set({
          status: input.status,
          implementedVersion: nextVersion,
          statusUpdatedBy: ctx.actor.personnelId,
          updatedAt: ctx.now,
        })
        .where(eq(suggestions.id, id)),
      auditStatement(ctx, null, AUDIT_ENTITY, id, "update", {
        before: {
          status: current.status,
          implemented_version: current.implementedVersion,
        },
        after: { status: input.status, implemented_version: nextVersion },
      }),
    ]);
  }
  return loadView(ctx.db, id);
}

/** Saran yang sudah diterapkan beserta versinya, untuk halaman Changelog. Boleh untuk semua login; tanpa pengirim dan isi. */
export async function listImplementedSuggestions(
  ctx: ServiceCtx,
): Promise<ImplementedSuggestionView[]> {
  const rows = await ctx.db
    .select({
      id: suggestions.id,
      title: suggestions.title,
      implementedVersion: suggestions.implementedVersion,
    })
    .from(suggestions)
    .where(
      and(
        eq(suggestions.status, "implemented"),
        isNotNull(suggestions.implementedVersion),
      ),
    )
    .orderBy(desc(suggestions.createdAt))
    .limit(SUGGESTION_LIST_LIMIT);
  return rows.flatMap((row) =>
    row.implementedVersion === null
      ? []
      : [
          {
            id: row.id,
            title: row.title,
            implemented_version: row.implementedVersion,
          },
        ],
  );
}
