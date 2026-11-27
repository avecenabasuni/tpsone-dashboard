// Service customer: pencarian dan find-or-create berdasarkan
// `normalized_name` (semua role), serta rename dan merge (admin).
import { asc, eq, sql } from "drizzle-orm";
import { normalizeName } from "../../shared/normalize";
import {
  type CustomerNameInput,
  type MergeInput,
  SEARCH_LIMIT,
} from "../../shared/schemas/customer";
import type { CustomerView, FindOrCreateResult } from "../../shared/types";
import { type Db, schema } from "../db/client";
import { isUniqueConstraintError } from "../db/errors";
import { containsLike } from "../db/like";
import type { Customer } from "../db/schema";
import { AppError } from "../errors";
import { canRenameOrMergeMaster } from "../policy";
import { auditStatement } from "./audit";
import type { ServiceCtx } from "./context";

const { customers, projects } = schema;

export function toCustomerView(row: Customer): CustomerView {
  return {
    id: row.id,
    name: row.name,
    normalized_name: row.normalizedName,
    created_at: row.createdAt,
    updated_at: row.updatedAt,
  };
}

export async function loadCustomer(db: Db, id: string): Promise<Customer> {
  const row = await db.query.customers.findFirst({
    where: eq(customers.id, id),
  });
  if (!row) {
    throw new AppError("not_found", "Customer tidak ditemukan.");
  }
  return row;
}

function findByNormalized(db: Db, normalizedName: string) {
  return db.query.customers.findFirst({
    where: eq(customers.normalizedName, normalizedName),
  });
}

/**
 * Maksimal 20 customer yang `normalized_name`-nya mengandung input (setelah
 * dinormalisasi dan dipotong 50 byte). Input kosong mengembalikan 20 pertama
 * urut nama.
 */
export async function searchCustomers(
  ctx: ServiceCtx,
  q: string,
): Promise<CustomerView[]> {
  const term = normalizeName(q);
  const rows = await ctx.db
    .select()
    .from(customers)
    .where(term ? containsLike(customers.normalizedName, term) : undefined)
    .orderBy(asc(customers.name))
    .limit(SEARCH_LIMIT);
  return rows.map(toCustomerView);
}

/**
 * Pakai customer dengan `normalized_name` yang sama jika sudah ada. Jika
 * belum, buat baru beserta audit dalam satu batch.
 */
export async function findOrCreateCustomer(
  ctx: ServiceCtx,
  input: CustomerNameInput,
): Promise<FindOrCreateResult<CustomerView>> {
  const normalizedName = normalizeName(input.name);
  const existing = await findByNormalized(ctx.db, normalizedName);
  if (existing) {
    return { item: toCustomerView(existing), created: false };
  }

  const id = crypto.randomUUID();
  try {
    await ctx.db.batch([
      ctx.db.insert(customers).values({
        id,
        name: input.name,
        normalizedName,
        createdBy: ctx.actor.personnelId,
        createdAt: ctx.now,
        updatedAt: ctx.now,
      }),
      auditStatement(ctx, null, "customer", id, "create", {
        after: { name: input.name, normalized_name: normalizedName },
      }),
    ]);
  } catch (error) {
    // Permintaan bersamaan dengan nama yang sama: pakai entri pemenangnya.
    if (isUniqueConstraintError(error)) {
      const winner = await findByNormalized(ctx.db, normalizedName);
      if (winner) {
        return { item: toCustomerView(winner), created: false };
      }
    }
    throw error;
  }
  return {
    item: toCustomerView(await loadCustomer(ctx.db, id)),
    created: true,
  };
}

function assertCanRenameOrMerge(actor: ServiceCtx["actor"]): void {
  if (!canRenameOrMergeMaster(actor)) {
    throw new AppError(
      "forbidden",
      "Hanya admin yang dapat me-rename atau merge customer.",
    );
  }
}

/**
 * Rename customer (admin). `normalized_name` ikut diperbarui. Jika bentrok
 * dengan customer lain, ditolak 409 dengan saran merge.
 */
export async function renameCustomer(
  ctx: ServiceCtx,
  id: string,
  input: CustomerNameInput,
): Promise<CustomerView> {
  assertCanRenameOrMerge(ctx.actor);
  const current = await loadCustomer(ctx.db, id);
  const normalizedName = normalizeName(input.name);
  const clash = await findByNormalized(ctx.db, normalizedName);
  if (clash && clash.id !== id) {
    const message = `Nama bentrok dengan customer "${clash.name}". Gunakan merge untuk menggabungkan keduanya.`;
    throw new AppError("conflict", message, { name: message });
  }
  if (
    input.name === current.name &&
    normalizedName === current.normalizedName
  ) {
    return toCustomerView(current);
  }
  try {
    await ctx.db.batch([
      ctx.db
        .update(customers)
        .set({ name: input.name, normalizedName, updatedAt: ctx.now })
        .where(eq(customers.id, id)),
      auditStatement(ctx, null, "customer", id, "update", {
        before: {
          name: current.name,
          normalized_name: current.normalizedName,
        },
        after: { name: input.name, normalized_name: normalizedName },
      }),
    ]);
  } catch (error) {
    if (isUniqueConstraintError(error)) {
      throw new AppError(
        "conflict",
        "Nama bentrok dengan customer lain. Gunakan merge.",
      );
    }
    throw error;
  }
  return toCustomerView(await loadCustomer(ctx.db, id));
}

/**
 * Merge customer `id` ke `intoId` (admin): semua project (termasuk yang sudah
 * di-soft-delete) dipindahkan ke tujuan, customer sumber dihapus, dan audit
 * dicatat dalam satu batch.
 */
export async function mergeCustomer(
  ctx: ServiceCtx,
  id: string,
  input: MergeInput,
): Promise<CustomerView> {
  assertCanRenameOrMerge(ctx.actor);
  if (id === input.into_id) {
    throw new AppError("validation", "Input tidak valid", {
      into_id: "Customer tujuan harus berbeda dengan sumber.",
    });
  }
  const source = await loadCustomer(ctx.db, id);
  const target = await loadCustomer(ctx.db, input.into_id);

  // Audit ditaruh pertama supaya `moved_projects` dihitung sebelum project
  // dipindahkan, di dalam batch yang sama.
  await ctx.db.batch([
    auditStatement(
      ctx,
      null,
      "customer",
      id,
      "merge",
      {
        source: toCustomerView(source),
        into_id: target.id,
        into_name: target.name,
      },
      {
        moved_projects: sql`(select count(*) from ${projects} where ${projects.customerId} = ${id})`,
      },
    ),
    ctx.db
      .update(projects)
      // `updated_at` project sengaja tidak diubah: merge adalah koreksi
      // master data, bukan perubahan project.
      .set({ customerId: target.id })
      .where(eq(projects.customerId, id)),
    ctx.db.delete(customers).where(eq(customers.id, id)),
    ctx.db
      .update(customers)
      .set({ updatedAt: ctx.now })
      .where(eq(customers.id, target.id)),
  ]);
  return toCustomerView(await loadCustomer(ctx.db, target.id));
}
