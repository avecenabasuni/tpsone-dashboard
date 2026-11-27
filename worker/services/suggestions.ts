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
  TenantRef,
} from "../../shared/types";
import { type Db, schema } from "../db/client";
import { AppError } from "../errors";
import { canManageSuggestions } from "../policy";
import { auditStatement } from "./audit";
import type { ServiceCtx } from "./context";
import { inTenants } from "./tenant-scope";

const { personnel, suggestions, tenants } = schema;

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

/** Snapshot `[{ id, name }]` dari kolom `sender_tenants_json`. Nilai rusak dianggap kosong. */
function parseSnapshot(json: string | null): TenantRef[] {
  if (json === null) return [];
  try {
    const parsed: unknown = JSON.parse(json);
    if (!Array.isArray(parsed)) return [];
    return parsed.flatMap((item): TenantRef[] => {
      const { id, name } = (item ?? {}) as Record<string, unknown>;
      return typeof id === "string" && typeof name === "string"
        ? [{ id, name }]
        : [];
    });
  } catch {
    return [];
  }
}

/** Nama Tenant yang masih ada, per id. Tenant yang sudah dihapus tidak muncul. */
async function loadTenantNames(
  db: Db,
  snapshots: TenantRef[][],
): Promise<Map<string, string>> {
  const ids = [...new Set(snapshots.flat().map((tenant) => tenant.id))];
  if (ids.length === 0) return new Map();
  const rows = await db
    .select({ id: tenants.id, name: tenants.name })
    .from(tenants)
    .where(inTenants(tenants.id, ids));
  return new Map(rows.map((row) => [row.id, row.name]));
}

/** Tenant pengirim: nama dari Tenant yang masih ada, fallback ke nama di snapshot (Req 14.3). */
async function toViews(
  db: Db,
  rows: SuggestionRow[],
): Promise<SuggestionView[]> {
  const snapshots = rows.map((row) =>
    parseSnapshot(row.suggestion.senderTenantsJson),
  );
  const names = await loadTenantNames(db, snapshots);
  return rows.map((row, index) =>
    toView(
      row,
      (snapshots[index] ?? []).map((tenant) => ({
        id: tenant.id,
        name: names.get(tenant.id) ?? tenant.name,
      })),
    ),
  );
}

function toView(
  { suggestion, fullName, shortName }: SuggestionRow,
  senderTenants: TenantRef[],
): SuggestionView {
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
    sender_tenants: senderTenants,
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
  const [view] = await toViews(db, [row]);
  if (!view) {
    throw new AppError("not_found", "Saran tidak ditemukan.");
  }
  return view;
}

/** Mengirim saran. Pengirim = actor session, status awal `new`. */
export async function createSuggestion(
  ctx: ServiceCtx,
  input: SuggestionCreateInput,
): Promise<{ id: string }> {
  const id = crypto.randomUUID();
  // Snapshot Pilihan_Tenant pengirim (Req 14.2). Nama dari Tenant_Akses, urut nama.
  const senderTenants: TenantRef[] = ctx.tenants.access
    .filter((tenant) => ctx.tenants.selected.includes(tenant.id))
    .map((tenant) => ({ id: tenant.id, name: tenant.name }));
  await ctx.db.batch([
    ctx.db.insert(suggestions).values({
      id,
      personnelId: ctx.actor.personnelId,
      title: input.title,
      body: input.body,
      status: "new",
      senderTenantsJson: JSON.stringify(senderTenants),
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
  return toViews(ctx.db, rows);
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
