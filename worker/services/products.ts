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
import { FIRST_TENANT_ID } from "../../shared/tenant";
import type { ProductView } from "../../shared/types";
import { type Db, schema } from "../db/client";
import { isForeignKeyError, isUniqueConstraintError } from "../db/errors";
import type { Product } from "../db/schema";
import { AppError } from "../errors";
import { canManageProducts } from "../policy";
import { auditStatement } from "./audit";
import type { ServiceCtx } from "./context";
import { roleIn } from "./tenant-scope";

const {
  certifications,
  personnel,
  personnelProducts,
  products,
  projectProducts,
} = schema;

const NAME_TAKEN = "Nama produk sudah dipakai.";
const IN_USE =
  "Produk masih dipakai dan tidak dapat dihapus. Lepas penugasannya atau nonaktifkan produk.";
/** Berapa nama staff yang disebut sebelum sisanya diringkas. */
const MAX_NAMES_IN_MESSAGE = 3;

type ProductUpdates = Partial<typeof products.$inferInsert>;

/**
 * Sementara (multi-tenant task 5.1): izin dicek terhadap peran actor di TPS 1.
 * Diganti peran di Tenant produk di task 9.
 */
function assertCanManageProducts(ctx: ServiceCtx): void {
  if (!canManageProducts(ctx.actor, roleIn(ctx, FIRST_TENANT_ID))) {
    throw new AppError(
      "forbidden",
      "Hanya manager atau admin yang dapat mengelola produk.",
    );
  }
}

function toView(row: Product): ProductView {
  return {
    id: row.id,
    name: row.name,
    color: row.color,
    active: row.active,
    created_at: row.createdAt,
    updated_at: row.updatedAt,
  };
}

async function loadRow(db: Db, id: string): Promise<Product> {
  const row = await db.query.products.findFirst({
    where: eq(products.id, id),
  });
  if (!row) {
    throw new AppError("not_found", "Produk tidak ditemukan.");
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
 * Staff aktif yang memegang produk `productId` dan tidak punya produk aktif
 * lain. Satu query dengan `NOT EXISTS`, tanpa N+1.
 */
async function findStrandedStaffNames(
  db: Db,
  productId: string,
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

/** Nama dianggap bentrok jika sama setelah dibandingkan tanpa huruf besar-kecil. */
async function assertNameAvailable(
  db: Db,
  name: string,
  exceptId?: string,
): Promise<void> {
  const [clash] = await db
    .select({ id: products.id })
    .from(products)
    .where(
      and(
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

/** Daftar produk, urut nama. `activeOnly` menyembunyikan produk nonaktif. */
export async function listProducts(
  ctx: ServiceCtx,
  options: { activeOnly: boolean },
): Promise<ProductView[]> {
  const rows = await ctx.db
    .select()
    .from(products)
    .where(options.activeOnly ? eq(products.active, true) : undefined)
    .orderBy(asc(products.name));
  return rows.map(toView);
}

export async function createProduct(
  ctx: ServiceCtx,
  input: ProductCreateInput,
): Promise<ProductView> {
  assertCanManageProducts(ctx);
  await assertNameAvailable(ctx.db, input.name);
  const id = crypto.randomUUID();
  await writeProducts(ctx.db, [
    ctx.db.insert(products).values({
      id,
      name: input.name,
      color: input.color,
      active: true,
      createdAt: ctx.now,
      updatedAt: ctx.now,
      // Sementara (multi-tenant task 2.4), diganti resolveWriteTenant di task 9.
      tenantId: FIRST_TENANT_ID,
    }),
    auditStatement(ctx, FIRST_TENANT_ID, "product", id, "create", {
      after: { name: input.name, color: input.color, active: true },
    }),
  ]);
  return toView(await loadRow(ctx.db, id));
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
  assertCanManageProducts(ctx);
  const current = await loadRow(ctx.db, id);
  if (patch.name !== undefined && patch.name !== current.name) {
    await assertNameAvailable(ctx.db, patch.name, id);
  }
  if (patch.active === false && current.active) {
    const stranded = await findStrandedStaffNames(ctx.db, id);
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
    to: Product[K] | undefined,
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
    return toView(current);
  }
  updates.updatedAt = ctx.now;
  await writeProducts(ctx.db, [
    ctx.db.update(products).set(updates).where(eq(products.id, id)),
    auditStatement(ctx, current.tenantId, "product", id, "update", {
      before,
      after,
    }),
  ]);
  return toView(await loadRow(ctx.db, id));
}

/**
 * Hapus permanen produk yang tidak dipakai. Snapshot produk dicatat di audit
 * dalam batch yang sama. Produk yang masih dipakai dibalas 409.
 */
export async function deleteProduct(
  ctx: ServiceCtx,
  id: string,
): Promise<{ id: string }> {
  assertCanManageProducts(ctx);
  const current = await loadRow(ctx.db, id);
  if (await isProductInUse(ctx.db, id)) {
    throw new AppError("conflict", IN_USE);
  }
  try {
    await ctx.db.batch([
      ctx.db.delete(products).where(eq(products.id, id)),
      auditStatement(ctx, current.tenantId, "product", id, "delete", {
        snapshot: toView(current),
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
