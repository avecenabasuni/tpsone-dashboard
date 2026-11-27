// Service personnel: profil tim, role, `is_admin`, status aktif, email, dan
// penugasan produk.
//
// Pola yang dipakai service lain:
// 1. Izin dicek di awal lewat `worker/policy.ts`, bukan di route.
// 2. Aturan bisnis dicek dengan membaca DB.
// 3. Data, relasi, dan `auditStatement` ditulis dalam satu `db.batch()`.
import {
  and,
  asc,
  count,
  eq,
  exists,
  inArray,
  ne,
  type SQL,
  sql,
} from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import { alias } from "drizzle-orm/sqlite-core";
import {
  type PersonnelCreateInput,
  type PersonnelProductsInput,
  type PersonnelUpdateInput,
  STAFF_PRODUCT_MESSAGE,
} from "../../shared/schemas/personnel";
import type {
  Actor,
  PersonnelMembership,
  PersonnelView,
} from "../../shared/types";
import { chunkRows } from "../db/bulk";
import { type Db, schema } from "../db/client";
import { isUniqueConstraintError } from "../db/errors";
import type { NewPersonnel, Personnel } from "../db/schema";
import { AppError } from "../errors";
import { canManageProducts, canManageUsers } from "../policy";
import { auditStatement, guardedAuditStatement } from "./audit";
import type { ServiceCtx } from "./context";
import { findPersonnelByEmail } from "./personnel-auth";
import {
  AUTO_MEMBERSHIP_TENANT_ID,
  deactivateFirstTenantMembershipStatements,
  firstTenantMembershipStatement,
} from "./tenant-members";
import {
  activeMembersOf,
  assertTenantSelected,
  inTenants,
  membersOf,
  ofTenant,
  resolveWriteTenant,
  roleIn,
} from "./tenant-scope";

const { personnel, personnelProducts, products, tenantMembers, tenants } =
  schema;

const EMAIL_TAKEN = "Email sudah dipakai personnel lain.";
const TENANT_NOT_FOUND = "Tim tidak ditemukan.";

type ProductLink = {
  personnelId: string;
  id: string;
  name: string;
  color: string;
  active: boolean;
};

type MembershipRow = PersonnelMembership & { personnelId: string };

/** Batas Tenant yang dipakai untuk produk dan keanggotaan di view. */
type ViewScope = { tenantIds: string[] | "all" };

function assertCanManageUsers(actor: Actor): void {
  if (!canManageUsers(actor)) {
    throw new AppError(
      "forbidden",
      "Hanya admin yang dapat mengelola personnel.",
    );
  }
}

/** Pilihan_Tenant request, atau semua Tenant untuk `?scope=all`. */
function selectedScope(ctx: ServiceCtx): ViewScope {
  return { tenantIds: ctx.tenants.selected };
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

/** Penugasan produk dibatasi Tenant di `scope` ("all" = tanpa batas). */
function linkTenantFilter(scope: ViewScope): SQL | undefined {
  return scope.tenantIds === "all"
    ? undefined
    : inTenants(personnelProducts.tenantId, scope.tenantIds);
}

/** Keanggotaan personnel, aktif maupun nonaktif, beserta nama Tenant. */
function selectMemberships(db: Db, where?: SQL) {
  return db
    .select({
      personnelId: tenantMembers.personnelId,
      tenantId: tenants.id,
      tenantName: tenants.name,
      active: tenantMembers.active,
      isTenantAdmin: tenantMembers.isTenantAdmin,
    })
    .from(tenantMembers)
    .innerJoin(tenants, eq(tenants.id, tenantMembers.tenantId))
    .where(where)
    .orderBy(asc(tenants.name), asc(tenants.id));
}

function membershipTenantFilter(scope: ViewScope): SQL | undefined {
  return scope.tenantIds === "all"
    ? undefined
    : inTenants(tenantMembers.tenantId, scope.tenantIds);
}

function toMembershipRows(
  rows: Awaited<ReturnType<typeof selectMemberships>>,
): MembershipRow[] {
  return rows.map((row) => ({
    personnelId: row.personnelId,
    tenant: { id: row.tenantId, name: row.tenantName },
    active: row.active,
    is_tenant_admin: row.isTenantAdmin,
  }));
}

function groupByPerson<T extends { personnelId: string }>(
  rows: T[],
): Map<string, T[]> {
  const grouped = new Map<string, T[]>();
  for (const row of rows) {
    const bucket = grouped.get(row.personnelId);
    if (bucket) {
      bucket.push(row);
    } else {
      grouped.set(row.personnelId, [row]);
    }
  }
  return grouped;
}

function toView(
  row: Personnel,
  links: ProductLink[],
  memberships: MembershipRow[],
): PersonnelView {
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
    memberships: memberships.map(({ tenant, active, is_tenant_admin }) => ({
      tenant,
      active,
      is_tenant_admin,
    })),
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

/**
 * Muat satu personnel untuk respons. Personnel bersifat global, jadi baris
 * tidak difilter Tenant. Produk dan keanggotaan dibatasi Pilihan_Tenant.
 */
async function loadView(ctx: ServiceCtx, id: string): Promise<PersonnelView> {
  const row = await ctx.db.query.personnel.findFirst({
    where: eq(personnel.id, id),
  });
  if (!row) {
    throw new AppError("not_found", "Personnel tidak ditemukan.");
  }
  const scope = selectedScope(ctx);
  const [links, memberships] = await ctx.db.batch([
    selectProductLinks(
      ctx.db,
      and(eq(personnelProducts.personnelId, id), linkTenantFilter(scope)),
    ),
    selectMemberships(
      ctx.db,
      and(eq(tenantMembers.personnelId, id), membershipTenantFilter(scope)),
    ),
  ]);
  return toView(row, links, toMembershipRows(memberships));
}

/** Jumlah produk aktif Tenant `tenantId` yang dipegang personnel. */
async function countActiveProducts(
  db: Db,
  personnelId: string,
  tenantId: string,
): Promise<number> {
  const [row] = await db
    .select({ value: count() })
    .from(personnelProducts)
    .innerJoin(products, eq(products.id, personnelProducts.productId))
    .where(
      and(
        eq(personnelProducts.personnelId, personnelId),
        ofTenant(personnelProducts.tenantId, tenantId),
        eq(products.active, true),
      ),
    );
  return row?.value ?? 0;
}

/**
 * Semua produk yang diminta harus ada, aktif, dan milik Tenant `tenantId`.
 * Melempar 400 jika tidak. Produk Tenant lain diperlakukan seperti tidak ada.
 */
async function assertProductsActive(
  db: Db,
  productIds: string[],
  tenantId: string,
): Promise<void> {
  if (productIds.length === 0) {
    return;
  }
  const found = await db
    .select({ id: products.id })
    .from(products)
    .where(
      and(
        inArray(products.id, productIds),
        eq(products.active, true),
        ofTenant(products.tenantId, tenantId),
      ),
    );
  if (found.length !== productIds.length) {
    throw new AppError("validation", "Input tidak valid", {
      product_ids: "Produk tidak ditemukan atau nonaktif.",
    });
  }
}

/**
 * Daftar personnel (Req 9.8, 2.9).
 * - Default: Anggota aktif Tenant di Pilihan_Tenant, dengan keanggotaan dan
 *   produk Tenant itu.
 * - `tenantId`: menyempit ke satu Tenant untuk pilihan form. Wajib ada di
 *   Pilihan_Tenant, selain itu 404 (Req 3.3).
 * - `includeInactive` (hanya yang berhak kelola user): ikut personnel nonaktif
 *   dan Anggota nonaktif, supaya nama untuk data lama tetap tersedia.
 * - `scope: "all"` (hanya yang berhak kelola user): semua personnel, termasuk
 *   yang tanpa keanggotaan.
 * - `role`: menyaring satu role.
 */
export async function listPersonnel(
  ctx: ServiceCtx,
  options: {
    includeInactive: boolean;
    tenantId?: string;
    role?: Personnel["role"];
    scope?: "all";
  },
): Promise<PersonnelView[]> {
  // Melihat personnel nonaktif mengikuti hak kelola user.
  if (options.includeInactive && !canManageUsers(ctx.actor)) {
    throw new AppError(
      "forbidden",
      "Hanya admin yang dapat melihat personnel nonaktif.",
    );
  }
  if (options.scope === "all" && !canManageUsers(ctx.actor)) {
    throw new AppError(
      "forbidden",
      "Hanya admin yang dapat melihat semua personnel.",
    );
  }
  if (options.tenantId !== undefined) {
    assertTenantSelected(ctx, options.tenantId, TENANT_NOT_FOUND);
  }

  const scope: ViewScope =
    options.scope === "all"
      ? { tenantIds: "all" }
      : {
          tenantIds:
            options.tenantId !== undefined
              ? [options.tenantId]
              : ctx.tenants.selected,
        };
  const memberCondition =
    scope.tenantIds === "all"
      ? undefined
      : options.includeInactive
        ? sql`${personnel.id} IN ${membersOf(scope.tenantIds)}`
        : sql`${personnel.id} IN ${activeMembersOf(scope.tenantIds)}`;

  const [rows, links, memberships] = await ctx.db.batch([
    ctx.db
      .select()
      .from(personnel)
      .where(
        and(
          memberCondition,
          options.includeInactive ? undefined : eq(personnel.active, true),
          options.role ? eq(personnel.role, options.role) : undefined,
        ),
      )
      .orderBy(asc(personnel.fullName)),
    selectProductLinks(ctx.db, linkTenantFilter(scope)),
    selectMemberships(ctx.db, membershipTenantFilter(scope)),
  ]);
  const linksByPerson = groupByPerson(links);
  const membershipsByPerson = groupByPerson(toMembershipRows(memberships));

  return rows.map((row) =>
    toView(
      row,
      linksByPerson.get(row.id) ?? [],
      membershipsByPerson.get(row.id) ?? [],
    ),
  );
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
  // Tahap_1: personnel baru otomatis Anggota Tenant keanggotaan otomatis,
  // jadi produknya wajib produk aktif Tenant itu (Req 6.4).
  await assertProductsActive(
    ctx.db,
    input.product_ids,
    AUTO_MEMBERSHIP_TENANT_ID,
  );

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
    tenantId: AUTO_MEMBERSHIP_TENANT_ID,
  }));
  // Empat kolom per baris. Dipecah supaya tiap query di bawah 100 parameter.
  const linkInserts = chunkRows(links, 4).map((chunk) =>
    ctx.db.insert(personnelProducts).values(chunk),
  );
  const audit = auditStatement(ctx, null, "personnel", id, "create", {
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
      // Tahap_1: setiap personnel baru otomatis Anggota aktif TPS 1 (MT-15).
      ...firstTenantMembershipStatement(ctx, id, { action: "create" }),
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

  return loadView(ctx, id);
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

  const nextRole = patch.role ?? current.role;
  const becomesStaff = patch.role === "staff" && current.role !== "staff";
  const reactivated = patch.active === true && !current.active;
  if (
    nextRole === "staff" &&
    (becomesStaff || reactivated) &&
    (await countActiveProducts(ctx.db, id, AUTO_MEMBERSHIP_TENANT_ID)) === 0
  ) {
    throw new AppError("validation", "Input tidak valid", {
      [becomesStaff ? "role" : "active"]: STAFF_PRODUCT_MESSAGE,
    });
  }

  // Ditentukan dari patch, bukan dari `current`, karena `current` bisa sudah
  // basi saat batch dijalankan (misalnya target baru saja dipromosikan admin).
  // Patch tanpa `false` di salah satu field ini tidak bisa mengurangi admin.
  const mayRemoveActiveAdmin =
    patch.is_admin === false || patch.active === false;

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
    return loadView(ctx, id);
  }
  updates.updatedAt = ctx.now;

  // Tahap_1 (MT-15): keanggotaan TPS 1 mengikuti status aktif personnel.
  // Resign menonaktifkannya tanpa melepas produk, aktifkan kembali
  // mengaktifkannya. Ditaruh di batch yang sama dengan update personnel.
  const resigned = patch.active === false && current.active;
  const membershipWrites = (guard?: SQL) => {
    if (reactivated) {
      return firstTenantMembershipStatement(ctx, id, {
        action: "update",
        guard,
      });
    }
    if (resigned) {
      return deactivateFirstTenantMembershipStatements(ctx, id, guard);
    }
    return [];
  };

  try {
    if (mayRemoveActiveAdmin) {
      // Guard dicek di dalam batch, saat statement dijalankan, supaya dua
      // permintaan bersamaan tidak sama-sama lolos. Jika masih ada admin aktif
      // lain, update kena 1 baris dan audit ditulis. Jika tidak, keduanya nol.
      const otherAdmin = alias(personnel, "other_admin");
      const guard = exists(
        ctx.db
          .select({ one: sql`1` })
          .from(otherAdmin)
          .where(
            and(
              eq(otherAdmin.isAdmin, true),
              eq(otherAdmin.active, true),
              ne(otherAdmin.id, id),
            ),
          ),
      );
      const [updated] = await ctx.db.batch([
        ctx.db
          .update(personnel)
          .set(updates)
          .where(and(eq(personnel.id, id), guard))
          .returning({ id: personnel.id }),
        guardedAuditStatement(
          ctx,
          null,
          "personnel",
          id,
          "update",
          { before, after },
          guard,
        ),
        ...membershipWrites(guard),
      ]);
      if (updated.length === 0) {
        throw new AppError(
          "conflict",
          "Harus tersisa minimal satu admin aktif.",
        );
      }
    } else {
      await ctx.db.batch([
        ctx.db.update(personnel).set(updates).where(eq(personnel.id, id)),
        auditStatement(ctx, null, "personnel", id, "update", {
          before,
          after,
        }),
        ...membershipWrites(),
      ]);
    }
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

  return loadView(ctx, id);
}

/** Izin kelola penugasan produk dicek terhadap peran actor di Tenant penugasan. */
function assertCanManageProducts(ctx: ServiceCtx, tenantId: string): void {
  if (!canManageProducts(ctx.actor, roleIn(ctx, tenantId))) {
    throw new AppError(
      "forbidden",
      "Hanya manager atau admin yang dapat mengubah penugasan produk.",
    );
  }
}

/**
 * Target penugasan wajib Anggota Tenant aktif (Req 6.4). Personnel nonaktif
 * (resign) cukup punya keanggotaan di Tenant itu, aktif atau tidak: di Tahap_1
 * resign hanya menonaktifkan keanggotaan, dan produk bagi staff yang akan
 * diaktifkan kembali harus bisa disiapkan lebih dulu (Req 19.7). Selain itu
 * dibalas 404 supaya personnel di luar Tenant tidak terungkap.
 */
async function assertAssignable(
  ctx: ServiceCtx,
  tenantId: string,
  target: Personnel,
): Promise<void> {
  const [member] = await ctx.db
    .select({ active: tenantMembers.active })
    .from(tenantMembers)
    .innerJoin(tenants, eq(tenants.id, tenantMembers.tenantId))
    .where(
      and(
        ofTenant(tenantMembers.tenantId, tenantId),
        eq(tenantMembers.personnelId, target.id),
        eq(tenants.status, "active"),
      ),
    )
    .limit(1);
  if (!member || (target.active && !member.active)) {
    throw new AppError("not_found", "Personnel tidak ditemukan di tim ini.");
  }
}

/** Status aktif produk Tenant `tenantId` yang diminta. Satu query, tanpa N+1. */
async function selectProductStatus(
  db: Db,
  productIds: string[],
  tenantId: string,
): Promise<{ id: string; active: boolean }[]> {
  if (productIds.length === 0) {
    return [];
  }
  return db
    .select({ id: products.id, active: products.active })
    .from(products)
    .where(
      and(
        inArray(products.id, productIds),
        ofTenant(products.tenantId, tenantId),
      ),
    );
}

/**
 * Set penugasan produk personnel di satu Tenant. `product_ids` berupa daftar
 * penuh setelah perubahan, bukan delta, dan hanya mengganti penugasan Tenant
 * itu. Produk wajib milik Tenant itu. Aturan:
 * - Staff wajib memegang minimal 1 produk aktif setelah perubahan. Manager
 *   boleh 0, supaya produk bisa disiapkan sebelum role diubah menjadi staff.
 * - Produk yang baru ditambahkan wajib ada dan aktif. Produk lama yang sudah
 *   nonaktif tetap boleh dipertahankan.
 * - Selisih (`added` dan `removed`) dicatat di audit. Tanpa selisih, tidak ada
 *   tulisan dan tidak ada baris audit.
 */
export async function setPersonnelProducts(
  ctx: ServiceCtx,
  id: string,
  input: PersonnelProductsInput,
): Promise<PersonnelView> {
  // Tenant di luar Pilihan_Tenant dibalas 404 (Req 3.3). Tanpa `tenant_id`,
  // dipakai Tenant tunggal di pilihan (400 "Pilih tim." jika lebih dari satu).
  if (input.tenant_id !== undefined) {
    assertTenantSelected(ctx, input.tenant_id, TENANT_NOT_FOUND);
  }
  const tenantId = resolveWriteTenant(ctx, input.tenant_id);
  assertCanManageProducts(ctx, tenantId);
  const current = await ctx.db.query.personnel.findFirst({
    where: eq(personnel.id, id),
  });
  if (!current) {
    throw new AppError("not_found", "Personnel tidak ditemukan.");
  }
  await assertAssignable(ctx, tenantId, current);
  // `product_ids` sudah unik karena schema men-dedupe input.
  const requested = input.product_ids;
  const requestedSet = new Set(requested);
  const held = await ctx.db
    .select({ productId: personnelProducts.productId })
    .from(personnelProducts)
    .where(
      and(
        eq(personnelProducts.personnelId, id),
        ofTenant(personnelProducts.tenantId, tenantId),
      ),
    );
  const heldSet = new Set(held.map((row) => row.productId));
  const added = requested.filter((productId) => !heldSet.has(productId));
  const removed = [...heldSet].filter(
    (productId) => !requestedSet.has(productId),
  );
  const statusById = new Map(
    (await selectProductStatus(ctx.db, requested, tenantId)).map((row) => [
      row.id,
      row,
    ]),
  );
  if (requested.some((productId) => !statusById.has(productId))) {
    throw new AppError("validation", "Input tidak valid", {
      product_ids: "Produk tidak ditemukan.",
    });
  }
  if (added.some((productId) => !statusById.get(productId)?.active)) {
    throw new AppError("validation", "Input tidak valid", {
      product_ids: "Produk nonaktif tidak dapat ditambahkan.",
    });
  }
  const activeCount = requested.filter(
    (productId) => statusById.get(productId)?.active,
  ).length;
  if (current.role === "staff" && activeCount === 0) {
    throw new AppError("validation", "Input tidak valid", {
      product_ids: STAFF_PRODUCT_MESSAGE,
    });
  }
  if (added.length === 0 && removed.length === 0) {
    return loadView(ctx, id);
  }
  const writes: [BatchItem<"sqlite">, ...BatchItem<"sqlite">[]] = [
    ctx.db
      .update(personnel)
      .set({ updatedAt: ctx.now })
      .where(eq(personnel.id, id)),
    // Audit penugasan produk memakai Tenant produk yang diubah.
    auditStatement(ctx, tenantId, "personnel", id, "update", {
      product_ids: { added, removed },
    }),
  ];
  // Setiap query menghapus produk dengan satu `personnel_id` dan daftar
  // `product_id`. Dua kolom per baris dihitung supaya tetap di bawah batas
  // 100 bound parameter D1.
  for (const chunk of chunkRows(removed, 2)) {
    writes.push(
      ctx.db
        .delete(personnelProducts)
        .where(
          and(
            eq(personnelProducts.personnelId, id),
            ofTenant(personnelProducts.tenantId, tenantId),
            inArray(personnelProducts.productId, chunk),
          ),
        ),
    );
  }
  const links = added.map((productId) => ({
    personnelId: id,
    productId,
    assignedAt: ctx.now,
    tenantId,
  }));
  for (const chunk of chunkRows(links, 4)) {
    writes.push(ctx.db.insert(personnelProducts).values(chunk));
  }
  await ctx.db.batch(writes);
  return loadView(ctx, id);
}
