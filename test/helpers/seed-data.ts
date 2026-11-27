// Data uji yang ditulis langsung ke D1 untuk menyiapkan kondisi awal. Dipakai
// bila menyiapkannya lewat API tidak perlu diuji. Setiap test mulai dari
// database yang sudah dimigrasi ulang (lihat `test/setup/apply-migrations.ts`).
import { env } from "cloudflare:workers";
import { and, eq } from "drizzle-orm";
import { FIRST_TENANT_ID } from "../../shared/tenant";
import { getDb, schema } from "../../worker/db/client";

export type ProductSeed = {
  name?: string;
  color?: string;
  active?: boolean;
  /** Default Tenant_Pertama `tnt_tps1`. */
  tenantId?: string;
};

/** Tambah produk langsung ke D1. Mengembalikan id produk. */
export async function insertProduct(seed: ProductSeed = {}): Promise<string> {
  const id = crypto.randomUUID();
  const now = Date.now();
  await getDb(env)
    .insert(schema.products)
    .values({
      id,
      name: seed.name ?? `Produk ${id.slice(0, 8)}`,
      color: seed.color ?? "#64748b",
      active: seed.active ?? true,
      createdAt: now,
      updatedAt: now,
      tenantId: seed.tenantId ?? FIRST_TENANT_ID,
    });
  return id;
}

/** Tugaskan produk ke personnel langsung ke D1 (default di Tenant_Pertama). */
export async function assignProducts(
  personnelId: string,
  productIds: string[],
  tenantId: string = FIRST_TENANT_ID,
): Promise<void> {
  if (productIds.length === 0) {
    return;
  }
  await getDb(env)
    .insert(schema.personnelProducts)
    .values(
      productIds.map((productId) => ({
        personnelId,
        productId,
        assignedAt: Date.now(),
        tenantId,
      })),
    );
}

/** Id produk yang dipegang personnel, diurutkan. */
export async function personnelProductIds(
  personnelId: string,
): Promise<string[]> {
  const rows = await getDb(env)
    .select({ productId: schema.personnelProducts.productId })
    .from(schema.personnelProducts)
    .where(eq(schema.personnelProducts.personnelId, personnelId));
  return rows.map((row) => row.productId).sort();
}

/** Seluruh baris `personnel_products`. Dipakai untuk memeriksa atomisitas. */
export async function allPersonnelProductRows() {
  return getDb(env).select().from(schema.personnelProducts);
}

/** Seluruh baris `audit_log`. Dipakai untuk membandingkan jumlah dan isinya. */
export async function allAuditRows() {
  return getDb(env).select().from(schema.auditLog);
}

/** Baris `audit_log` untuk satu entitas, urut waktu. */
export async function auditRowsFor(entity: string, entityId: string) {
  return getDb(env)
    .select()
    .from(schema.auditLog)
    .where(
      and(
        eq(schema.auditLog.entity, entity),
        eq(schema.auditLog.entityId, entityId),
      ),
    );
}
