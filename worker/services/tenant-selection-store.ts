// Penyimpanan Pilihan_Tenant terakhir per personnel (Req 9.3). Preferensi
// tampilan, jadi tidak ada baris audit. Dibaca `withSession` lewat
// `loadSessionData`; yang tersimpan baru dibersihkan terhadap Tenant_Akses
// saat dibaca (Req 9.4, 9.5).
import { eq } from "drizzle-orm";
import { TENANT_FORBIDDEN_MESSAGE } from "../../shared/schemas/tenant";
import { chunkRows } from "../db/bulk";
import { schema } from "../db/client";
import { AppError } from "../errors";
import type { ServiceCtx } from "./context";

const { personnelTenantSelections } = schema;

/**
 * Ganti Pilihan_Tenant tersimpan milik actor: hapus yang lama, simpan yang
 * baru, dalam satu `db.batch()`. Setiap ID wajib termasuk Tenant_Akses actor,
 * selain itu 403 dan pilihan lama tidak berubah.
 *
 * @returns pilihan yang disimpan (tanpa duplikat, urutan kemunculan pertama).
 */
export async function replaceTenantSelection(
  ctx: ServiceCtx,
  tenantIds: readonly string[],
): Promise<string[]> {
  const accessIds = new Set(ctx.tenants.access.map((t) => t.id));
  const selected = [...new Set(tenantIds)];
  if (selected.length === 0 || !selected.every((id) => accessIds.has(id))) {
    throw new AppError("forbidden", TENANT_FORBIDDEN_MESSAGE);
  }

  const personnelId = ctx.actor.personnelId;
  const rows = selected.map((tenantId) => ({ personnelId, tenantId }));
  await ctx.db.batch([
    ctx.db
      .delete(personnelTenantSelections)
      .where(eq(personnelTenantSelections.personnelId, personnelId)),
    ...chunkRows(rows, 2).map((chunk) =>
      ctx.db.insert(personnelTenantSelections).values(chunk),
    ),
  ]);
  return selected;
}
