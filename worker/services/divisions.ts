// Service divisi penjualan (ERI, CI, FSI, ISD, CME).
//
// Daftar bisa dibaca semua login. Create dan update hanya admin. Tidak ada
// hapus: divisi dinonaktifkan lewat `active`. Setiap penulisan memakai
// `auditStatement` dalam satu `db.batch()`.
import { asc, eq } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import type {
  DivisionCreateInput,
  DivisionUpdateInput,
} from "../../shared/schemas/division";
import type { Actor, DivisionView } from "../../shared/types";
import { type Db, schema } from "../db/client";
import { isUniqueConstraintError } from "../db/errors";
import type { SalesDivision } from "../db/schema";
import { AppError } from "../errors";
import { canManageDivisions } from "../policy";
import { auditStatement } from "./audit";
import type { ServiceCtx } from "./context";

const { salesDivisions } = schema;

const CODE_TAKEN = "Kode divisi sudah dipakai.";

type DivisionUpdates = Partial<typeof salesDivisions.$inferInsert>;

function assertCanManageDivisions(actor: Actor): void {
  if (!canManageDivisions(actor)) {
    throw new AppError("forbidden", "Hanya admin yang dapat mengelola divisi.");
  }
}

function toView(row: SalesDivision): DivisionView {
  return { id: row.id, code: row.code, name: row.name, active: row.active };
}

async function loadRow(db: Db, id: string): Promise<SalesDivision> {
  const row = await db.query.salesDivisions.findFirst({
    where: eq(salesDivisions.id, id),
  });
  if (!row) {
    throw new AppError("not_found", "Divisi tidak ditemukan.");
  }
  return row;
}

/** Jalankan penulisan dalam satu batch. Kode yang bentrok dipetakan ke 409. */
async function writeDivision(
  db: Db,
  statements: [BatchItem<"sqlite">, ...BatchItem<"sqlite">[]],
): Promise<void> {
  try {
    await db.batch(statements);
  } catch (error) {
    if (isUniqueConstraintError(error)) {
      throw new AppError("conflict", CODE_TAKEN, { code: CODE_TAKEN });
    }
    throw error;
  }
}

export async function listDivisions(ctx: ServiceCtx): Promise<DivisionView[]> {
  const rows = await ctx.db
    .select()
    .from(salesDivisions)
    .orderBy(asc(salesDivisions.code));
  return rows.map(toView);
}

export async function createDivision(
  ctx: ServiceCtx,
  input: DivisionCreateInput,
): Promise<DivisionView> {
  assertCanManageDivisions(ctx.actor);
  const id = crypto.randomUUID();
  await writeDivision(ctx.db, [
    ctx.db.insert(salesDivisions).values({
      id,
      code: input.code,
      name: input.name,
      active: true,
    }),
    auditStatement(ctx, null, "division", id, "create", {
      after: { code: input.code, name: input.name, active: true },
    }),
  ]);
  return toView(await loadRow(ctx.db, id));
}

export async function updateDivision(
  ctx: ServiceCtx,
  id: string,
  patch: DivisionUpdateInput,
): Promise<DivisionView> {
  assertCanManageDivisions(ctx.actor);
  const current = await loadRow(ctx.db, id);
  // Hanya field yang benar-benar berubah yang ditulis dan dicatat di audit.
  const updates: DivisionUpdates = {};
  const before: Record<string, unknown> = {};
  const after: Record<string, unknown> = {};
  const track = <K extends "code" | "name" | "active">(
    column: K,
    to: SalesDivision[K] | undefined,
  ) => {
    if (to === undefined || to === current[column]) {
      return;
    }
    updates[column] = to;
    before[column] = current[column];
    after[column] = to;
  };
  track("code", patch.code);
  track("name", patch.name);
  track("active", patch.active);
  if (Object.keys(updates).length === 0) {
    return toView(current);
  }
  await writeDivision(ctx.db, [
    ctx.db.update(salesDivisions).set(updates).where(eq(salesDivisions.id, id)),
    auditStatement(ctx, null, "division", id, "update", { before, after }),
  ]);
  return toView(await loadRow(ctx.db, id));
}
