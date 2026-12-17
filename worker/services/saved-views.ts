// Tampilan tersimpan per user. Semua fungsi membatasi ke milik actor sendiri;
// ID dari client hanya dipakai bersama personnel actor.
import { and, asc, count, eq } from "drizzle-orm";
import {
  funnelViewStateSchema,
  MAX_SAVED_VIEWS,
  type SavedViewCreateInput,
  type SavedViewUpdateInput,
} from "../../shared/schemas/saved-views";
import type { SavedViewView } from "../../shared/types";
import { schema } from "../db/client";
import { isUniqueConstraintError } from "../db/errors";
import { AppError } from "../errors";
import type { ServiceCtx } from "./context";

const { savedViews } = schema;
type Row = typeof savedViews.$inferSelect;

function toView(row: Row): SavedViewView {
  let state = funnelViewStateSchema.parse({});
  try {
    state = funnelViewStateSchema.parse(JSON.parse(row.stateJson));
  } catch {
    // Isi lama yang tidak valid diabaikan; tampilan tetap bisa dihapus.
  }
  return {
    id: row.id,
    page: row.page,
    name: row.name,
    state,
    updated_at: row.updatedAt,
  };
}

const NAME_TAKEN = { name: "Nama tampilan sudah dipakai." };

export async function listSavedViews(
  ctx: ServiceCtx,
  page: "funnel",
): Promise<{ items: SavedViewView[] }> {
  const rows = await ctx.db
    .select()
    .from(savedViews)
    .where(
      and(
        eq(savedViews.personnelId, ctx.actor.personnelId),
        eq(savedViews.page, page),
      ),
    )
    .orderBy(asc(savedViews.name));
  return { items: rows.map(toView) };
}

export async function createSavedView(
  ctx: ServiceCtx,
  input: SavedViewCreateInput,
): Promise<SavedViewView> {
  const [existing] = await ctx.db
    .select({ value: count() })
    .from(savedViews)
    .where(
      and(
        eq(savedViews.personnelId, ctx.actor.personnelId),
        eq(savedViews.page, input.page),
      ),
    );
  if ((existing?.value ?? 0) >= MAX_SAVED_VIEWS) {
    throw new AppError(
      "conflict",
      `Maksimal ${MAX_SAVED_VIEWS} tampilan tersimpan. Hapus yang tidak dipakai.`,
    );
  }
  const row: Row = {
    id: crypto.randomUUID(),
    personnelId: ctx.actor.personnelId,
    page: input.page,
    name: input.name,
    stateJson: JSON.stringify(input.state),
    createdAt: ctx.now,
    updatedAt: ctx.now,
  };
  try {
    await ctx.db.insert(savedViews).values(row);
  } catch (error) {
    if (isUniqueConstraintError(error))
      throw new AppError("conflict", NAME_TAKEN.name, NAME_TAKEN);
    throw error;
  }
  return toView(row);
}

async function loadOwn(ctx: ServiceCtx, id: string): Promise<Row> {
  const row = await ctx.db.query.savedViews.findFirst({
    where: and(
      eq(savedViews.id, id),
      eq(savedViews.personnelId, ctx.actor.personnelId),
    ),
  });
  if (!row) throw new AppError("not_found", "Tampilan tidak ditemukan.");
  return row;
}

export async function updateSavedView(
  ctx: ServiceCtx,
  id: string,
  input: SavedViewUpdateInput,
): Promise<SavedViewView> {
  const row = await loadOwn(ctx, id);
  const values = {
    name: input.name ?? row.name,
    stateJson: input.state ? JSON.stringify(input.state) : row.stateJson,
    updatedAt: ctx.now,
  };
  try {
    await ctx.db.update(savedViews).set(values).where(eq(savedViews.id, id));
  } catch (error) {
    if (isUniqueConstraintError(error))
      throw new AppError("conflict", NAME_TAKEN.name, NAME_TAKEN);
    throw error;
  }
  return toView({ ...row, ...values });
}

export async function deleteSavedView(
  ctx: ServiceCtx,
  id: string,
): Promise<{ id: string }> {
  await loadOwn(ctx, id);
  await ctx.db.delete(savedViews).where(eq(savedViews.id, id));
  return { id };
}
