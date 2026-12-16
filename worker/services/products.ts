// Service produk (master data): daftar produk yang dipegang TPS.
//
// Izin dicek di setiap fungsi lewat `worker/policy.ts`. Setiap penulisan
// (create, update, delete) memakai `auditStatement` dalam satu `db.batch()`.
// Penghapusan hanya untuk produk yang tidak dipakai (lihat `isProductInUse`).
import { and, asc, count, eq, ne, notExists, sql } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import { alias } from "drizzle-orm/sqlite-core";
import type {
  ProductCreateInput,
  ProductUpdateInput,
} from "../../shared/schemas/product";
import type { ProductView } from "../../shared/types";
import { type Db, schema } from "../db/client";
import { isForeignKeyError, isUniqueConstraintError } from "../db/errors";
import { AppError } from "../errors";
import { canAddProduct, canManageProducts } from "../policy";
import { auditStatement } from "./audit";
import type { ServiceCtx } from "./context";
import {
  activeMembersOf,
  assertTenantSelected,
  inSelectedTenants,
  type NoTenantUpdate,
  ofTenant,
  resolveWriteTenant,
  roleIn,
} from "./tenant-scope";

const {
  certifications,
  personnel,
  personnelProducts,
  products,
  projectProducts,
  tenants,
} = schema;

const NAME_TAKEN = "Nama produk sudah ada di tim ini.";
const NOT_FOUND = "Produk tidak ditemukan.";
const IN_USE =
  "Produk masih dipakai dan tidak dapat dihapus. Lepas penugasannya atau nonaktifkan produk.";
/** Berapa nama staff yang disebut sebelum sisanya diringkas. */
const MAX_NAMES_IN_MESSAGE = 3;

type ProductUpdates = NoTenantUpdate<Partial<typeof products.$inferInsert>>;

/** Produk beserta Tenant pemiliknya. */
function selectProducts(db: Db) {
  return db
    .select({
      product: products,
      tenantName: tenants.name,
    })
    .from(products)
    .innerJoin(tenants, eq(tenants.id, products.tenantId));
}

type ProductRow = Awaited<ReturnType<typeof selectProducts>>[number];

function assertCanManageProducts(ctx: ServiceCtx, tenantId: string): void {
  if (!canManageProducts(ctx.actor, roleIn(ctx, tenantId))) {
    throw new AppError(
      "forbidden",
      "Hanya manager atau admin yang dapat mengelola produk.",
    );
  }
}

function toView(row: ProductRow): ProductView {
  const { product } = row;
  return {
    id: product.id,
    name: product.name,
    color: product.color,
    active: product.active,
    tenant: { id: product.tenantId, name: row.tenantName },
    created_at: product.createdAt,
    updated_at: product.updatedAt,
  };
}

/** Muat produk by-id dalam Pilihan_Tenant. Di luar pilihan dibalas 404 (Req 3.3). */
async function loadRow(ctx: ServiceCtx, id: string): Promise<ProductRow> {
  const [row] = await selectProducts(ctx.db)
    .where(and(eq(products.id, id), inSelectedTenants(ctx, products.tenantId)))
    .limit(1);
  if (!row) {
    throw new AppError("not_found", NOT_FOUND);
  }
  return row;
}

/**
 * Apakah produk masih dipakai di penugasan personnel, project (termasuk project
 * yang sudah di-soft-delete, karena barisnya masih merujuk produk), atau
 * sertifikasi.
 */
export async function isProductInUse(
  db: Db,
  productId: string,
): Promise<boolean> {
  const [assigned, inProject, inCertification] = await db.batch([
    db
      .select({ value: count() })
      .from(personnelProducts)
      .where(eq(personnelProducts.productId, productId)),
    db
      .select({ value: count() })
      .from(projectProducts)
      .where(eq(projectProducts.productId, productId)),
    db
      .select({ value: count() })
      .from(certifications)
      .where(eq(certifications.productId, productId)),
  ]);
  return (
    (assigned[0]?.value ?? 0) > 0 ||
    (inProject[0]?.value ?? 0) > 0 ||
    (inCertification[0]?.value ?? 0) > 0
  );
}

/**
 * Staff aktif, Anggota aktif Tenant produk, yang memegang produk `productId`
 * dan tidak punya produk aktif lain di Tenant itu (Req induk 4.12, Req 6.5).
 * Satu query dengan `NOT EXISTS`, tanpa N+1.
 */
async function findStrandedStaffNames(
  db: Db,
  productId: string,
  tenantId: string,
): Promise<string[]> {
  const otherLink = alias(personnelProducts, "other_link");
  const otherProduct = alias(products, "other_product");
  const rows = await db
    .select({ fullName: personnel.fullName })
    .from(personnel)
    .innerJoin(
      personnelProducts,
      eq(personnelProducts.personnelId, personnel.id),
    )
    .where(
      and(
        eq(personnel.role, "staff"),
        eq(personnel.active, true),
        eq(personnelProducts.productId, productId),
        ofTenant(personnelProducts.tenantId, tenantId),
        sql`${personnel.id} IN ${activeMembersOf([tenantId])}`,
        notExists(
          db
            .select({ one: sql<number>`1` })
            .from(otherLink)
            .innerJoin(otherProduct, eq(otherProduct.id, otherLink.productId))
            .where(
              and(
                eq(otherLink.personnelId, personnel.id),
                eq(otherProduct.active, true),
                ne(otherProduct.id, productId),
                ofTenant(otherProduct.tenantId, tenantId),
              ),
            ),
        ),
      ),
    )
    .orderBy(asc(personnel.fullName));
  return rows.map((row) => row.fullName);
}

/** "A", "A dan B", atau "A, B, C dan 2 staff lainnya". */
function joinNames(names: string[]): string {
  const shown = names.slice(0, MAX_NAMES_IN_MESSAGE);
  const rest = names.length - shown.length;
  if (rest > 0) {
    return `${shown.join(", ")} dan ${rest} staff lainnya`;
  }
  const last = shown.pop() ?? "";
  return shown.length > 0 ? `${shown.join(", ")} dan ${last}` : last;
}

/**
 * Nama dianggap bentrok jika sama dengan produk lain di Tenant yang sama
 * setelah dibandingkan tanpa huruf besar-kecil (Req 6.2). Nama yang sama di
 * Tenant lain diizinkan (Req 6.3).
 */
async function assertNameAvailable(
  db: Db,
  tenantId: string,
  name: string,
  exceptId?: string,
): Promise<void> {
  const [clash] = await db
    .select({ id: products.id })
    .from(products)
    .where(
      and(
        ofTenant(products.tenantId, tenantId),
        sql`lower(${products.name}) = lower(${name})`,
        exceptId ? ne(products.id, exceptId) : undefined,
      ),
    )
    .limit(1);
  if (clash) {
    throw new AppError("conflict", NAME_TAKEN, { name: NAME_TAKEN });
  }
}

/**
 * Jalankan penulisan dalam satu batch. Pelanggaran unik pada nama (misalnya
 * dua permintaan bersamaan) dipetakan ke 409.
 */
async function writeProducts(
  db: Db,
  statements: [BatchItem<"sqlite">, ...BatchItem<"sqlite">[]],
): Promise<void> {
  try {
    await db.batch(statements);
  } catch (error) {
    if (isUniqueConstraintError(error)) {
      throw new AppError("conflict", NAME_TAKEN, { name: NAME_TAKEN });
    }
    throw error;
  }
}

/**
 * Daftar produk di Pilihan_Tenant, urut nama. `activeOnly` menyembunyikan
 * produk nonaktif. `tenantId` menyempit ke satu Tenant untuk pilihan form dan
 * wajib ada di Pilihan_Tenant, selain itu 404 (Req 3.3, 7.4).
 */
export async function listProducts(
  ctx: ServiceCtx,
  options: { activeOnly: boolean; tenantId?: string },
): Promise<ProductView[]> {
  if (options.tenantId !== undefined) {
    assertTenantSelected(ctx, options.tenantId, "Tim tidak ditemukan.");
  }
  const rows = await selectProducts(ctx.db)
    .where(
      and(
        options.tenantId !== undefined
          ? ofTenant(products.tenantId, options.tenantId)
          : inSelectedTenants(ctx, products.tenantId),
        options.activeOnly ? eq(products.active, true) : undefined,
      ),
    )
    .orderBy(asc(products.name));
  return rows.map(toView);
}

/**
 * Saran nama produk saat menambah produk: nama produk aktif di semua tim aktif,
 * unik tanpa beda huruf besar/kecil. Hanya nama dan warna, tanpa info tim.
 */
export async function listProductNameSuggestions(
  ctx: ServiceCtx,
): Promise<{ name: string; color: string }[]> {
  const rows = await ctx.db
    .select({ name: products.name, color: products.color })
    .from(products)
    .innerJoin(tenants, eq(tenants.id, products.tenantId))
    .where(and(eq(products.active, true), eq(tenants.status, "active")))
    .orderBy(asc(products.createdAt));
  const byName = new Map<string, { name: string; color: string }>();
  for (const row of rows) {
    const key = row.name.toLowerCase();
    if (!byName.has(key)) byName.set(key, row);
  }
  return [...byName.values()].sort((a, b) => a.name.localeCompare(b.name));
}

export async function createProduct(
  ctx: ServiceCtx,
  input: ProductCreateInput,
): Promise<ProductView> {
  const tenantId = resolveWriteTenant(ctx, input.tenant_id);
  if (!canAddProduct(ctx.actor, roleIn(ctx, tenantId))) {
    throw new AppError(
      "forbidden",
      "Hanya anggota tim ini yang dapat menambah produk.",
    );
  }
  await assertNameAvailable(ctx.db, tenantId, input.name);
  const { name } = input;
  const id = crypto.randomUUID();
  await writeProducts(ctx.db, [
    ctx.db.insert(products).values({
      id,
      name,
      color: input.color,
      active: true,
      createdAt: ctx.now,
      updatedAt: ctx.now,
      tenantId,
    }),
    auditStatement(ctx, tenantId, "product", id, "create", {
      after: { name, color: input.color, active: true },
    }),
  ]);
  return toView(await loadRow(ctx, id));
}

/**
 * Ubah nama, warna, atau status aktif. Menonaktifkan produk ditolak 409 jika
 * ada staff aktif yang akan tidak punya produk aktif lagi.
 */
export async function updateProduct(
  ctx: ServiceCtx,
  id: string,
  patch: ProductUpdateInput,
): Promise<ProductView> {
  const currentRow = await loadRow(ctx, id);
  const current = currentRow.product;
  assertCanManageProducts(ctx, current.tenantId);
  if (patch.name !== undefined && patch.name !== current.name) {
    await assertNameAvailable(ctx.db, current.tenantId, patch.name, id);
  }
  if (patch.active === false && current.active) {
    const stranded = await findStrandedStaffNames(ctx.db, id, current.tenantId);
    if (stranded.length > 0) {
      throw new AppError(
        "conflict",
        `Tidak dapat menonaktifkan produk: ${joinNames(stranded)} akan tidak memegang produk aktif.`,
      );
    }
  }
  // Hanya field yang benar-benar berubah yang ditulis dan dicatat di audit.
  const updates: ProductUpdates = {};
  const before: Record<string, unknown> = {};
  const after: Record<string, unknown> = {};
  const track = <K extends "name" | "color" | "active">(
    column: K,
    to: ProductUpdates[K] | undefined,
  ) => {
    if (to === undefined || to === current[column]) {
      return;
    }
    updates[column] = to;
    before[column] = current[column];
    after[column] = to;
  };
  track("name", patch.name);
  track("color", patch.color);
  track("active", patch.active);
  if (Object.keys(updates).length === 0) {
    return toView(currentRow);
  }
  updates.updatedAt = ctx.now;
  await writeProducts(ctx.db, [
    ctx.db
      .update(products)
      .set(updates)
      .where(
        and(eq(products.id, id), ofTenant(products.tenantId, current.tenantId)),
      ),
    auditStatement(ctx, current.tenantId, "product", id, "update", {
      before,
      after,
    }),
  ]);
  return toView(await loadRow(ctx, id));
}

/**
 * Hapus permanen produk yang tidak dipakai. Snapshot produk dicatat di audit
 * dalam batch yang sama. Produk yang masih dipakai dibalas 409.
 */
export async function deleteProduct(
  ctx: ServiceCtx,
  id: string,
): Promise<{ id: string }> {
  const currentRow = await loadRow(ctx, id);
  const current = currentRow.product;
  assertCanManageProducts(ctx, current.tenantId);
  if (await isProductInUse(ctx.db, id)) {
    throw new AppError("conflict", IN_USE);
  }
  try {
    await ctx.db.batch([
      ctx.db
        .delete(products)
        .where(
          and(
            eq(products.id, id),
            ofTenant(products.tenantId, current.tenantId),
          ),
        ),
      auditStatement(ctx, current.tenantId, "product", id, "delete", {
        snapshot: toView(currentRow),
      }),
    ]);
  } catch (error) {
    // Penugasan baru bisa masuk di antara pengecekan dan batch. Kunci asing
    // menolaknya, dan hasilnya tetap 409.
    if (isForeignKeyError(error)) {
      throw new AppError("conflict", IN_USE);
    }
    throw error;
  }
  return { id };
}
