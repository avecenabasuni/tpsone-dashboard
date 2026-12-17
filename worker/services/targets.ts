// Target penjualan per produk/principal untuk seluruh perusahaan.
//
// - Baca: semua pengguna login (angka target dipakai dashboard semua role).
// - Tulis/hapus: hanya admin (`canManageSettings`), dicek di sini.
// - Target global, bukan per tim: tidak difilter Pilihan_Tenant. Produk
//   dicocokkan lewat nama ter-normalisasi supaya "Fortinet" di semua tim masuk
//   ke target yang sama.
import { and, asc, eq } from "drizzle-orm";
import type { TargetUpsertInput } from "../../shared/schemas/targets";
import type { ProductTargetView } from "../../shared/types";
import { schema } from "../db/client";
import type { ProductTarget } from "../db/schema";
import { AppError } from "../errors";
import { canManageSettings } from "../policy";
import { auditStatement } from "./audit";
import type { ServiceCtx } from "./context";

const { productTargets } = schema;
const AUDIT_ENTITY = "product_target";

/** Kunci pencocokan produk lintas tim: huruf kecil, spasi dirapikan. */
export function productKeyOf(name: string): string {
  return name.trim().replace(/\s+/g, " ").toLowerCase();
}

function toView(row: ProductTarget): ProductTargetView {
  return {
    id: row.id,
    product_name: row.productName,
    year: row.year,
    currency: row.currency,
    q1: row.q1,
    q2: row.q2,
    q3: row.q3,
    q4: row.q4,
    total: row.q1 + row.q2 + row.q3 + row.q4,
    updated_at: row.updatedAt,
  };
}

function assertCanWrite(ctx: ServiceCtx): void {
  if (!canManageSettings(ctx.actor)) {
    throw new AppError("forbidden", "Target hanya bisa diubah admin.");
  }
}

/** `GET /api/targets?year=`: target satu tahun, urut nama produk. */
export async function listTargets(
  ctx: ServiceCtx,
  year: number,
): Promise<{ items: ProductTargetView[] }> {
  const rows = await ctx.db
    .select()
    .from(productTargets)
    .where(eq(productTargets.year, year))
    .orderBy(asc(productTargets.productKey), asc(productTargets.currency));
  return { items: rows.map(toView) };
}

/**
 * `PUT /api/targets`: buat atau ganti target (produk + tahun + mata uang
 * unik). Nama tampilan mengikuti isian terakhir.
 */
export async function upsertTarget(
  ctx: ServiceCtx,
  input: TargetUpsertInput,
): Promise<ProductTargetView> {
  assertCanWrite(ctx);
  const productKey = productKeyOf(input.product_name);
  const existing = await ctx.db.query.productTargets.findFirst({
    where: and(
      eq(productTargets.productKey, productKey),
      eq(productTargets.year, input.year),
      eq(productTargets.currency, input.currency),
    ),
  });
  const values = {
    productName: input.product_name.trim().replace(/\s+/g, " "),
    q1: input.q1,
    q2: input.q2,
    q3: input.q3,
    q4: input.q4,
    updatedAt: ctx.now,
    updatedBy: ctx.actor.personnelId,
  };
  if (existing) {
    await ctx.db.batch([
      ctx.db
        .update(productTargets)
        .set(values)
        .where(eq(productTargets.id, existing.id)),
      auditStatement(ctx, null, AUDIT_ENTITY, existing.id, "update", {
        before: toView(existing),
        after: { ...toView({ ...existing, ...values }) },
      }),
    ]);
    return toView({ ...existing, ...values });
  }
  const row: ProductTarget = {
    id: crypto.randomUUID(),
    productKey,
    year: input.year,
    currency: input.currency,
    ...values,
  };
  await ctx.db.batch([
    ctx.db.insert(productTargets).values(row),
    auditStatement(ctx, null, AUDIT_ENTITY, row.id, "create", {
      after: toView(row),
    }),
  ]);
  return toView(row);
}

/** `DELETE /api/targets/:id`. */
export async function deleteTarget(
  ctx: ServiceCtx,
  id: string,
): Promise<{ id: string }> {
  assertCanWrite(ctx);
  const existing = await ctx.db.query.productTargets.findFirst({
    where: eq(productTargets.id, id),
  });
  if (!existing) throw new AppError("not_found", "Target tidak ditemukan.");
  await ctx.db.batch([
    ctx.db.delete(productTargets).where(eq(productTargets.id, id)),
    auditStatement(ctx, null, AUDIT_ENTITY, id, "delete", {
      snapshot: toView(existing),
    }),
  ]);
  return { id };
}
