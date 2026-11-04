// Service personnel: profil tim, role, `is_admin`, status aktif, dan email.
//
// Pola yang dipakai service lain:
// 1. Izin dicek di awal lewat `worker/policy.ts`, bukan di route.
// 2. Aturan bisnis dicek dengan membaca DB.
// 3. Data, relasi, dan `auditStatement` ditulis dalam satu `db.batch()`.
//
// Penugasan produk (`PUT /personnel/:id/products`) ada di Task 3.5.
import { and, asc, count, eq, inArray, ne, type SQL } from "drizzle-orm";
import type {
  PersonnelCreateInput,
  PersonnelUpdateInput,
} from "../../shared/schemas/personnel";
import type { Actor, PersonnelView } from "../../shared/types";
import { chunkRows } from "../db/bulk";
import { type Db, schema } from "../db/client";
import { isUniqueConstraintError } from "../db/errors";
import type { NewPersonnel, Personnel } from "../db/schema";
import { AppError } from "../errors";
import { canManageUsers } from "../policy";
import { auditStatement } from "./audit";
import type { ServiceCtx } from "./context";
import { findPersonnelByEmail } from "./personnel-auth";

const { personnel, personnelProducts, products } = schema;

const EMAIL_TAKEN = "Email sudah dipakai personnel lain.";

type ProductLink = {
  personnelId: string;
  id: string;
  name: string;
  color: string;
  active: boolean;
};

function assertCanManageUsers(actor: Actor): void {
  if (!canManageUsers(actor)) {
    throw new AppError(
      "forbidden",
      "Hanya admin yang dapat mengelola personnel.",
    );
  }
}

/** Relasi personnel dan produk. Dibaca dalam satu query, tanpa N+1. */
function selectProductLinks(db: Db, where?: SQL) {
  return db
    .select({
      personnelId: personnelProducts.personnelId,
      id: products.id,
      name: products.name,
      color: products.color,
      active: products.active,
    })
    .from(personnelProducts)
    .innerJoin(products, eq(products.id, personnelProducts.productId))
    .where(where)
    .orderBy(asc(products.name));
}

function groupLinksByPerson(links: ProductLink[]): Map<string, ProductLink[]> {
  const grouped = new Map<string, ProductLink[]>();
  for (const link of links) {
    const bucket = grouped.get(link.personnelId);
    if (bucket) {
      bucket.push(link);
    } else {
      grouped.set(link.personnelId, [link]);
    }
  }
  return grouped;
}

function toView(row: Personnel, links: ProductLink[]): PersonnelView {
  return {
    id: row.id,
    email: row.email,
    full_name: row.fullName,
    short_name: row.shortName,
    title: row.title,
    role: row.role,
    is_admin: row.isAdmin,
    active: row.active,
    linked: row.userId !== null,
    product_ids: links.map((link) => link.id),
    products: links.map(({ id, name, color, active }) => ({
      id,
      name,
      color,
      active,
    })),
    created_at: row.createdAt,
    updated_at: row.updatedAt,
  };
}

async function loadView(db: Db, id: string): Promise<PersonnelView> {
  const row = await db.query.personnel.findFirst({
    where: eq(personnel.id, id),
  });
  if (!row) {
    throw new AppError("not_found", "Personnel tidak ditemukan.");
  }
  const links = await selectProductLinks(
    db,
    eq(personnelProducts.personnelId, id),
  );
  return toView(row, links);
}

/** Jumlah produk aktif yang dipegang personnel. */
async function countActiveProducts(
  db: Db,
  personnelId: string,
): Promise<number> {
  const [row] = await db
    .select({ value: count() })
    .from(personnelProducts)
    .innerJoin(products, eq(products.id, personnelProducts.productId))
    .where(
      and(
        eq(personnelProducts.personnelId, personnelId),
        eq(products.active, true),
      ),
    );
  return row?.value ?? 0;
}

/** Jumlah admin aktif selain personnel `personnelId`. */
async function countOtherActiveAdmins(
  db: Db,
  personnelId: string,
): Promise<number> {
  const [row] = await db
    .select({ value: count() })
    .from(personnel)
    .where(
      and(
        eq(personnel.isAdmin, true),
        eq(personnel.active, true),
        ne(personnel.id, personnelId),
      ),
    );
  return row?.value ?? 0;
}

/** Semua produk yang diminta harus ada dan aktif. Melempar 400 jika tidak. */
async function assertProductsActive(
  db: Db,
  productIds: string[],
): Promise<void> {
  if (productIds.length === 0) {
    return;
  }
  const found = await db
    .select({ id: products.id })
    .from(products)
    .where(and(inArray(products.id, productIds), eq(products.active, true)));
  if (found.length !== productIds.length) {
    throw new AppError("validation", "Input tidak valid", {
      product_ids: "Produk tidak ditemukan atau nonaktif.",
    });
  }
}

/** Daftar personnel. Melihat yang nonaktif hanya untuk admin. */
export async function listPersonnel(
  ctx: ServiceCtx,
  options: { includeInactive: boolean },
): Promise<PersonnelView[]> {
  // Melihat personnel nonaktif mengikuti hak kelola user.
  if (options.includeInactive && !canManageUsers(ctx.actor)) {
    throw new AppError(
      "forbidden",
      "Hanya admin yang dapat melihat personnel nonaktif.",
    );
  }

  const rows = await ctx.db
    .select()
    .from(personnel)
    .where(options.includeInactive ? undefined : eq(personnel.active, true))
    .orderBy(asc(personnel.fullName));
  const linksByPerson = groupLinksByPerson(await selectProductLinks(ctx.db));

  return rows.map((row) => toView(row, linksByPerson.get(row.id) ?? []));
}

/** Tambah personnel. Staff wajib memegang minimal 1 produk aktif. */
export async function createPersonnel(
  ctx: ServiceCtx,
  input: PersonnelCreateInput,
): Promise<PersonnelView> {
  assertCanManageUsers(ctx.actor);

  if (await findPersonnelByEmail(ctx.db, input.email)) {
    throw new AppError("conflict", "Email sudah terdaftar sebagai personnel.", {
      email: EMAIL_TAKEN,
    });
  }
  await assertProductsActive(ctx.db, input.product_ids);

  const id = crypto.randomUUID();
  const now = ctx.now;
  const row: NewPersonnel = {
    id,
    email: input.email,
    fullName: input.full_name,
    shortName: input.short_name,
    title: input.title ?? null,
    role: input.role,
    isAdmin: input.is_admin,
    active: true,
    createdAt: now,
    updatedAt: now,
  };
  const links = input.product_ids.map((productId) => ({
    personnelId: id,
    productId,
    assignedAt: now,
  }));
  // Tiga kolom per baris. Dipecah supaya tiap query di bawah 100 parameter.
  const linkInserts = chunkRows(links, 3).map((chunk) =>
    ctx.db.insert(personnelProducts).values(chunk),
  );
  const audit = auditStatement(ctx, "personnel", id, "create", {
    after: {
      email: input.email,
      full_name: input.full_name,
      short_name: input.short_name,
      title: row.title,
      role: input.role,
      is_admin: input.is_admin,
      active: true,
      product_ids: input.product_ids,
    },
  });

  try {
    await ctx.db.batch([
      ctx.db.insert(personnel).values(row),
      ...linkInserts,
      audit,
    ]);
  } catch (error) {
    if (isUniqueConstraintError(error)) {
      throw new AppError(
        "conflict",
        "Email sudah terdaftar sebagai personnel.",
        { email: EMAIL_TAKEN },
      );
    }
    throw error;
  }

  return loadView(ctx.db, id);
}

/**
 * Ubah profil personnel. Penugasan produk tidak diubah di sini. Aturan:
 * - Email terkunci setelah akun tertaut (`user_id` terisi).
 * - Role menjadi staff hanya jika personnel sudah memegang produk aktif.
 * - Tidak boleh tersisa nol admin aktif.
 */
export async function updatePersonnel(
  ctx: ServiceCtx,
  id: string,
  patch: PersonnelUpdateInput,
): Promise<PersonnelView> {
  assertCanManageUsers(ctx.actor);

  const current = await ctx.db.query.personnel.findFirst({
    where: eq(personnel.id, id),
  });
  if (!current) {
    throw new AppError("not_found", "Personnel tidak ditemukan.");
  }

  if (patch.email !== undefined && patch.email !== current.email) {
    if (current.userId !== null) {
      throw new AppError(
        "conflict",
        "Email tidak dapat diubah karena akun sudah tertaut ke login.",
        { email: "Email terkunci setelah akun tertaut." },
      );
    }
    if (await findPersonnelByEmail(ctx.db, patch.email)) {
      throw new AppError(
        "conflict",
        "Email sudah terdaftar sebagai personnel.",
        {
          email: EMAIL_TAKEN,
        },
      );
    }
  }

  if (
    patch.role === "staff" &&
    current.role !== "staff" &&
    (await countActiveProducts(ctx.db, id)) === 0
  ) {
    throw new AppError("validation", "Input tidak valid", {
      role: "Staff wajib memegang minimal 1 produk.",
    });
  }

  const nextIsAdmin = patch.is_admin ?? current.isAdmin;
  const nextActive = patch.active ?? current.active;
  const losesActiveAdmin =
    current.isAdmin && current.active && !(nextIsAdmin && nextActive);
  if (losesActiveAdmin && (await countOtherActiveAdmins(ctx.db, id)) === 0) {
    throw new AppError("conflict", "Harus tersisa minimal satu admin aktif.");
  }

  // Hanya field yang benar-benar berubah yang ditulis dan dicatat di audit.
  const updates: Partial<NewPersonnel> = {};
  const before: Record<string, unknown> = {};
  const after: Record<string, unknown> = {};
  const track = <K extends keyof NewPersonnel>(
    field: string,
    column: K,
    from: NewPersonnel[K],
    to: NewPersonnel[K] | undefined,
  ) => {
    if (to === undefined || to === from) {
      return;
    }
    updates[column] = to;
    before[field] = from;
    after[field] = to;
  };
  track("full_name", "fullName", current.fullName, patch.full_name);
  track("short_name", "shortName", current.shortName, patch.short_name);
  track("title", "title", current.title, patch.title);
  track("email", "email", current.email, patch.email);
  track("role", "role", current.role, patch.role);
  track("is_admin", "isAdmin", current.isAdmin, patch.is_admin);
  track("active", "active", current.active, patch.active);

  if (Object.keys(updates).length === 0) {
    return loadView(ctx.db, id);
  }
  updates.updatedAt = ctx.now;

  try {
    await ctx.db.batch([
      ctx.db.update(personnel).set(updates).where(eq(personnel.id, id)),
      auditStatement(ctx, "personnel", id, "update", { before, after }),
    ]);
  } catch (error) {
    if (isUniqueConstraintError(error)) {
      throw new AppError(
        "conflict",
        "Email sudah terdaftar sebagai personnel.",
        {
          email: EMAIL_TAKEN,
        },
      );
    }
    throw error;
  }

  return loadView(ctx.db, id);
}
