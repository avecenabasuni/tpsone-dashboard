// Service tipe aktivitas: daftar/pencarian dan find-or-create berdasarkan
// `normalized_name`. Tipe aktivitas adalah Data_Bersama: semua pengguna login
// memilih dari daftar, dan hanya Admin_Global yang menambah (Req 5.6, 5.8).
import { asc, eq } from "drizzle-orm";
import { normalizeName } from "../../shared/normalize";
import type { ActivityTypeNameInput } from "../../shared/schemas/activity";
import { SEARCH_LIMIT } from "../../shared/schemas/customer";
import type { ActivityTypeView, FindOrCreateResult } from "../../shared/types";
import { type Db, schema } from "../db/client";
import { isUniqueConstraintError } from "../db/errors";
import { containsLike } from "../db/like";
import type { ActivityType } from "../db/schema";
import { AppError } from "../errors";
import { canManageActivityTypes } from "../policy";
import { auditStatement } from "./audit";
import type { ServiceCtx } from "./context";

const { activityTypes } = schema;

/** Batas daftar tanpa kata kunci (filter halaman Aktivitas memuat semuanya). */
const LIST_ALL_LIMIT = 200;

export function toActivityTypeView(row: ActivityType): ActivityTypeView {
  return {
    id: row.id,
    name: row.name,
    normalized_name: row.normalizedName,
  };
}

function findByNormalized(db: Db, normalizedName: string) {
  return db.query.activityTypes.findFirst({
    where: eq(activityTypes.normalizedName, normalizedName),
  });
}

/** Tipe aktivitas harus ada. Dipakai saat aktivitas dibuat atau diubah. */
export async function assertActivityTypeExists(
  db: Db,
  id: string,
): Promise<void> {
  const row = await db.query.activityTypes.findFirst({
    where: eq(activityTypes.id, id),
  });
  if (!row) {
    throw new AppError("validation", "Input tidak valid", {
      type_id: "Tipe aktivitas tidak dikenal.",
    });
  }
}

/**
 * Tanpa kata kunci: semua tipe (maks 200) urut nama, untuk filter. Dengan kata
 * kunci: maks 20 tipe yang `normalized_name`-nya mengandung input.
 */
export async function searchActivityTypes(
  ctx: ServiceCtx,
  q: string,
): Promise<ActivityTypeView[]> {
  const term = normalizeName(q);
  const rows = await ctx.db
    .select()
    .from(activityTypes)
    .where(term ? containsLike(activityTypes.normalizedName, term) : undefined)
    .orderBy(asc(activityTypes.name))
    .limit(term ? SEARCH_LIMIT : LIST_ALL_LIMIT);
  return rows.map(toActivityTypeView);
}

/**
 * Pakai tipe dengan `normalized_name` yang sama jika sudah ada. Jika belum,
 * buat baru beserta audit dalam satu batch. Non Admin_Global dibalas 403
 * tanpa perubahan data (Req 5.8).
 */
export async function findOrCreateActivityType(
  ctx: ServiceCtx,
  input: ActivityTypeNameInput,
): Promise<FindOrCreateResult<ActivityTypeView>> {
  if (!canManageActivityTypes(ctx.actor)) {
    throw new AppError(
      "forbidden",
      "Hanya admin yang dapat menambah tipe aktivitas.",
    );
  }
  const normalizedName = normalizeName(input.name);
  const existing = await findByNormalized(ctx.db, normalizedName);
  if (existing) {
    return { item: toActivityTypeView(existing), created: false };
  }

  const id = crypto.randomUUID();
  try {
    await ctx.db.batch([
      ctx.db.insert(activityTypes).values({
        id,
        name: input.name,
        normalizedName,
        createdBy: ctx.actor.personnelId,
        createdAt: ctx.now,
      }),
      auditStatement(ctx, null, "activity_type", id, "create", {
        after: { name: input.name, normalized_name: normalizedName },
      }),
    ]);
  } catch (error) {
    // Permintaan bersamaan dengan nama yang sama: pakai entri pemenangnya.
    if (isUniqueConstraintError(error)) {
      const winner = await findByNormalized(ctx.db, normalizedName);
      if (winner) {
        return { item: toActivityTypeView(winner), created: false };
      }
    }
    throw error;
  }
  const created = await ctx.db.query.activityTypes.findFirst({
    where: eq(activityTypes.id, id),
  });
  if (!created) {
    throw new AppError("not_found", "Tipe aktivitas tidak ditemukan.");
  }
  return { item: toActivityTypeView(created), created: true };
}
