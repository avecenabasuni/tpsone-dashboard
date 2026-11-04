// Service customer: pencarian dan find-or-create berdasarkan
// `normalized_name`. Semua role boleh membuat customer.
import { asc, eq } from "drizzle-orm";
import { normalizeName } from "../../shared/normalize";
import type { CustomerNameInput } from "../../shared/schemas/customer";
import { SEARCH_LIMIT } from "../../shared/schemas/customer";
import type { CustomerView, FindOrCreateResult } from "../../shared/types";
import { type Db, schema } from "../db/client";
import { isUniqueConstraintError } from "../db/errors";
import { containsLike } from "../db/like";
import type { Customer } from "../db/schema";
import { AppError } from "../errors";
import { auditStatement } from "./audit";
import type { ServiceCtx } from "./context";

const { customers } = schema;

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
      auditStatement(ctx, "customer", id, "create", {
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
