// Keanggotaan Tenant (design.md multi-tenant, "Siklus hidup keanggotaan dan
// Tenant"): tambah dan aktifkan kembali, nonaktifkan, peran Admin_Tenant, dan
// statement keanggotaan untuk personnel baru dan resign (`personnel.ts`).
//
// Setiap penulisan dan audit-nya berada dalam satu `db.batch()`. Pengecekan
// yang bisa balapan (staff satu Tenant, project open) dicek dulu untuk pesan,
// lalu dijaga guard SQL di setiap statement batch.
import {
  and,
  asc,
  count,
  eq,
  inArray,
  isNull,
  type SQL,
  sql,
} from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import { STAFF_PRODUCT_MESSAGE } from "../../shared/schemas/personnel";
import type {
  TenantMemberAddInput,
  TenantMemberUpdateInput,
} from "../../shared/schemas/tenant";
import type { Actor, TenantMemberView, TenantRef } from "../../shared/types";
import { chunkRows } from "../db/bulk";
import { type Db, schema } from "../db/client";
import type { Personnel, Tenant, TenantMember } from "../db/schema";
import { AppError } from "../errors";
import { canManageTenants } from "../policy";
import { auditStatement, guardedAuditStatement } from "./audit";
import type { ServiceCtx } from "./context";
import { ofTenant } from "./tenant-scope";

const {
  personnel,
  personnelProducts,
  products,
  projects,
  tenantMembers,
  tenants,
} = schema;

const TENANT_NOT_FOUND = "Tim tidak ditemukan.";
const TENANT_ARCHIVED = "Tim ini diarsip.";
const MEMBER_NOT_FOUND = "Anggota tidak ditemukan di tim ini.";
const MEMBERSHIP_CHANGED =
  "Keanggotaan berubah saat disimpan. Muat ulang lalu coba lagi.";
const PRODUCT_ASSIGN_MESSAGE =
  "Penugasan produk Anggota aktif diubah lewat PUT /api/personnel/:id/products.";

type Batch = [BatchItem<"sqlite">, ...BatchItem<"sqlite">[]];

/**
 * `updated_at` keanggotaan yang naik monoton per personnel (MT-13):
 * `MAX(:now, COALESCE(MAX(updated_at) keanggotaan personnel itu, 0) + 1)`.
 * Versi SQL untuk statement yang menulis satu baris keanggotaan. Subquery-nya
 * tidak berkorelasi (personnel lewat bound parameter), jadi dievaluasi sekali.
 */
export function membershipStamp(
  ctx: Pick<ServiceCtx, "now">,
  personnelId: string,
): SQL {
  return sql`MAX(${ctx.now}, COALESCE((SELECT MAX(${tenantMembers.updatedAt}) FROM ${tenantMembers} WHERE ${tenantMembers.personnelId} = ${personnelId}), 0) + 1)`;
}

/**
 * Versi nilai `membershipStamp` untuk UPDATE yang mengenai beberapa baris
 * (resign manager yang aktif di beberapa Tenant). Dihitung sekali di service
 * dari keanggotaan yang dimuat sebelum batch, lalu dikirim sebagai satu
 * parameter, supaya tidak bergantung pada subquery korelasi yang bisa membaca
 * baris yang sudah diubah statement yang sama.
 */
export function membershipStampValue(
  now: number,
  maxUpdatedAt: number | null,
): number {
  return Math.max(now, (maxUpdatedAt ?? 0) + 1);
}

function assertCanManageMembers(actor: Actor): void {
  if (!canManageTenants(actor)) {
    throw new AppError(
      "forbidden",
      "Hanya admin yang dapat mengelola anggota tim.",
    );
  }
}

function andAll(conditions: SQL[]): SQL {
  return sql.join(
    conditions.map((c) => sql`(${c})`),
    sql` AND `,
  );
}

/** Keanggotaan (t, p) ada dan berstatus `active`. */
function membershipIs(
  tenantId: string,
  personnelId: string,
  active: boolean,
): SQL {
  return sql`EXISTS (SELECT 1 FROM tenant_members AS mm WHERE mm.tenant_id = ${tenantId} AND mm.personnel_id = ${personnelId} AND mm.active = ${active ? 1 : 0})`;
}

/**
 * Guard staff satu Tenant (Req 2.2, 16.5): personnel punya keanggotaan aktif
 * di Tenant aktif selain `tenantId`. Tenant diarsip diabaikan.
 */
export function activeInOtherTenant(
  personnelId: string,
  tenantId: string,
): SQL {
  return sql`EXISTS (SELECT 1 FROM tenant_members AS om JOIN tenants AS ot ON ot.id = om.tenant_id WHERE om.personnel_id = ${personnelId} AND om.active = 1 AND ot.status = 'active' AND om.tenant_id <> ${tenantId})`;
}

/**
 * Project open yang dipegang personnel sebagai owner divisi Tenant itu
 * (Req 15.2), termasuk project bersama yang berasal dari divisi lain.
 */
function openProjectsCondition(personnelId: string, tenantId: string): SQL {
  return and(
    eq(projects.isClosed, false),
    isNull(projects.deletedAt),
    sql`EXISTS (SELECT 1 FROM project_divisions AS od WHERE od.project_id = ${projects.id} AND od.tenant_id = ${tenantId} AND od.owner_id = ${personnelId})`,
  ) as SQL;
}

function noOpenProjects(personnelId: string, tenantId: string): SQL {
  return sql`NOT EXISTS (SELECT 1 FROM ${projects} WHERE ${openProjectsCondition(personnelId, tenantId)})`;
}

/** `json` array produk Tenant itu yang dipegang personnel, dibaca di batch. */
function releasedProductIds(personnelId: string, tenantId: string): SQL {
  return sql`json((SELECT json_group_array(${personnelProducts.productId}) FROM ${personnelProducts} WHERE ${personnelProducts.tenantId} = ${tenantId} AND ${personnelProducts.personnelId} = ${personnelId}))`;
}

async function countOpenProjects(
  db: Db,
  personnelId: string,
  tenantId: string,
): Promise<number> {
  const [row] = await db
    .select({ value: count() })
    .from(projects)
    .where(openProjectsCondition(personnelId, tenantId));
  return row?.value ?? 0;
}

function openProjectsError(open: number): AppError {
  return new AppError(
    "conflict",
    `Masih ada ${open} project open. Alihkan dulu lewat ganti pemilik.`,
  );
}

function staffElsewhereError(other: TenantRef): AppError {
  return new AppError(
    "conflict",
    `Staff ini masih aktif di tim ${other.name}. Nonaktifkan dulu keanggotaannya.`,
  );
}

async function loadTenant(db: Db, tenantId: string): Promise<Tenant> {
  const row = await db.query.tenants.findFirst({
    where: eq(tenants.id, tenantId),
  });
  if (!row) {
    throw new AppError("not_found", TENANT_NOT_FOUND);
  }
  return row;
}

/** Tenant untuk keanggotaan baru: wajib ada (404) dan aktif (409). */
export async function loadActiveTenantForMembership(
  db: Db,
  tenantId: string,
): Promise<Tenant> {
  const tenant = await loadTenant(db, tenantId);
  if (tenant.status !== "active") {
    throw new AppError("conflict", TENANT_ARCHIVED);
  }
  return tenant;
}

async function loadMembership(
  db: Db,
  tenantId: string,
  personnelId: string,
): Promise<TenantMember | undefined> {
  return db.query.tenantMembers.findFirst({
    where: and(
      ofTenant(tenantMembers.tenantId, tenantId),
      eq(tenantMembers.personnelId, personnelId),
    ),
  });
}

/** Tenant aktif lain tempat personnel menjadi Anggota aktif, jika ada. */
async function findActiveElsewhere(
  db: Db,
  personnelId: string,
  tenantId: string,
): Promise<TenantRef | undefined> {
  const [row] = await db
    .select({ id: tenants.id, name: tenants.name })
    .from(tenantMembers)
    .innerJoin(tenants, eq(tenants.id, tenantMembers.tenantId))
    .where(
      and(
        eq(tenantMembers.personnelId, personnelId),
        eq(tenantMembers.active, true),
        eq(tenants.status, "active"),
        sql`${tenantMembers.tenantId} <> ${tenantId}`,
      ),
    )
    .orderBy(asc(tenants.name))
    .limit(1);
  return row;
}

/**
 * Produk untuk keanggotaan: semua wajib milik Tenant itu dan aktif (400).
 * Staff wajib minimal 1 produk (Req 2.5, 6.5).
 */
async function assertMemberProducts(
  db: Db,
  tenantId: string,
  role: Personnel["role"],
  productIds: string[],
): Promise<void> {
  if (role === "staff" && productIds.length === 0) {
    throw new AppError("validation", "Input tidak valid", {
      product_ids: STAFF_PRODUCT_MESSAGE,
    });
  }
  if (productIds.length === 0) return;
  const found = await db
    .select({ id: products.id, active: products.active })
    .from(products)
    .where(
      and(
        inArray(products.id, productIds),
        ofTenant(products.tenantId, tenantId),
      ),
    );
  if (found.length !== productIds.length) {
    throw new AppError("validation", "Input tidak valid", {
      product_ids: "Produk bukan milik tim ini.",
    });
  }
  if (found.some((row) => !row.active)) {
    throw new AppError("validation", "Input tidak valid", {
      product_ids: "Produk nonaktif tidak dapat ditambahkan.",
    });
  }
}

/**
 * Insert penugasan produk Tenant itu ber-guard. Produk dibaca ulang di batch
 * (harus aktif dan milik Tenant). Dipecah supaya tiap query jauh di bawah 100
 * bound parameter (1 parameter per produk + parameter guard).
 */
function guardedProductInserts(
  ctx: ServiceCtx,
  tenantId: string,
  personnelId: string,
  productIds: string[],
  guard: SQL,
): BatchItem<"sqlite">[] {
  return chunkRows(productIds, 2).map((chunk) =>
    ctx.db
      .insert(personnelProducts)
      .select(
        // Urutan kolom sama dengan tabel: personnel_id, product_id,
        // assigned_at, tenant_id.
        sql`SELECT ${personnelId}, ${products.id}, ${ctx.now}, ${tenantId} FROM ${products} WHERE ${inArray(products.id, chunk)} AND ${products.tenantId} = ${tenantId} AND ${products.active} = 1 AND ${guard}`,
      )
      .onConflictDoNothing(),
  );
}

/**
 * Statement keanggotaan aktif untuk personnel yang baru dibuat (`POST
 * /personnel` dengan `tenant_id`). Penugasan produk ditulis pemanggil.
 */
export function newMemberStatements(
  ctx: ServiceCtx,
  tenantId: string,
  personnelId: string,
  productIds: string[],
) {
  return [
    ctx.db.insert(tenantMembers).values({
      tenantId,
      personnelId,
      isTenantAdmin: false,
      active: true,
      createdAt: ctx.now,
      updatedAt: membershipStamp(ctx, personnelId),
    }),
    auditStatement(ctx, tenantId, "tenant_member", personnelId, "create", {
      after: {
        tenant_id: tenantId,
        personnel_id: personnelId,
        active: true,
        is_tenant_admin: false,
        product_ids: productIds,
      },
    }),
  ] as const;
}

/**
 * Nonaktifkan satu keanggotaan aktif (Req 2.7): audit dengan
 * `released_product_ids` (sebelum delete), `active = 0` tanpa Admin_Tenant
 * dengan stamp, lalu lepas penugasan produk Tenant itu. Semua statement
 * memakai `guard` yang sama. Update memakai `.returning()`, dan hasil kosong
 * berarti tidak ada yang berubah.
 */
export function deactivateMemberStatements(
  ctx: ServiceCtx,
  tenantId: string,
  personnelId: string,
  options: { wasTenantAdmin: boolean; guard: SQL },
) {
  const audit = guardedAuditStatement(
    ctx,
    tenantId,
    "tenant_member",
    personnelId,
    "update",
    {
      tenant_id: tenantId,
      personnel_id: personnelId,
      before: { active: true, is_tenant_admin: options.wasTenantAdmin },
      after: { active: false, is_tenant_admin: false },
    },
    andAll([membershipIs(tenantId, personnelId, true), options.guard]),
    { released_product_ids: releasedProductIds(personnelId, tenantId) },
  );
  const update = ctx.db
    .update(tenantMembers)
    .set({
      active: false,
      isTenantAdmin: false,
      updatedAt: membershipStamp(ctx, personnelId),
    })
    .where(
      and(
        ofTenant(tenantMembers.tenantId, tenantId),
        eq(tenantMembers.personnelId, personnelId),
        eq(tenantMembers.active, true),
        options.guard,
      ),
    )
    .returning({ personnelId: tenantMembers.personnelId });
  const release = ctx.db
    .delete(personnelProducts)
    .where(
      and(
        ofTenant(personnelProducts.tenantId, tenantId),
        eq(personnelProducts.personnelId, personnelId),
        options.guard,
      ),
    );
  return [audit, update, release] as const;
}

/** Keanggotaan aktif personnel untuk resign, dengan `updated_at` terbaru. */
export async function loadMembershipsForResign(
  db: Db,
  personnelId: string,
): Promise<{
  active: { tenantId: string; isTenantAdmin: boolean }[];
  maxUpdatedAt: number | null;
}> {
  const rows = await db
    .select({
      tenantId: tenantMembers.tenantId,
      isTenantAdmin: tenantMembers.isTenantAdmin,
      active: tenantMembers.active,
      updatedAt: tenantMembers.updatedAt,
    })
    .from(tenantMembers)
    .where(eq(tenantMembers.personnelId, personnelId));
  const maxUpdatedAt = rows.reduce<number | null>(
    (max, row) => (max === null || row.updatedAt > max ? row.updatedAt : max),
    null,
  );
  return {
    active: rows
      .filter((row) => row.active)
      .map(({ tenantId, isTenantAdmin }) => ({ tenantId, isTenantAdmin })),
    maxUpdatedAt,
  };
}

/**
 * Resign (Req 15.4): untuk setiap keanggotaan aktif, audit `tenant_member`
 * dengan `released_product_ids`, lalu semua keanggotaan aktif menjadi nonaktif
 * tanpa Admin_Tenant dengan satu stamp, dan semua penugasan produk dilepas.
 * Keanggotaan yang sudah nonaktif tidak disentuh (Req 8.9). Semua statement
 * memakai `guard` pemanggil (guard admin terakhir).
 */
export function resignMemberStatements(
  ctx: ServiceCtx,
  personnelId: string,
  memberships: {
    active: { tenantId: string; isTenantAdmin: boolean }[];
    maxUpdatedAt: number | null;
  },
  guard: SQL,
): BatchItem<"sqlite">[] {
  const audits = memberships.active.map((m) =>
    guardedAuditStatement(
      ctx,
      m.tenantId,
      "tenant_member",
      personnelId,
      "update",
      {
        tenant_id: m.tenantId,
        personnel_id: personnelId,
        before: { active: true, is_tenant_admin: m.isTenantAdmin },
        after: { active: false, is_tenant_admin: false },
      },
      andAll([membershipIs(m.tenantId, personnelId, true), guard]),
      { released_product_ids: releasedProductIds(personnelId, m.tenantId) },
    ),
  );
  return [
    ...audits,
    ctx.db
      .update(tenantMembers)
      .set({
        active: false,
        isTenantAdmin: false,
        updatedAt: membershipStampValue(ctx.now, memberships.maxUpdatedAt),
      })
      .where(
        and(
          eq(tenantMembers.personnelId, personnelId),
          eq(tenantMembers.active, true),
          guard,
        ),
      ),
    ctx.db
      .delete(personnelProducts)
      .where(and(eq(personnelProducts.personnelId, personnelId), guard)),
  ];
}

/** Keanggotaan aktif personnel di Tenant berstatus aktif (cek ubah role, Req 2.4). */
export async function activeMembershipsInActiveTenants(
  db: Db,
  personnelId: string,
): Promise<string[]> {
  const rows = await db
    .select({ tenantId: tenantMembers.tenantId })
    .from(tenantMembers)
    .innerJoin(tenants, eq(tenants.id, tenantMembers.tenantId))
    .where(
      and(
        eq(tenantMembers.personnelId, personnelId),
        eq(tenantMembers.active, true),
        eq(tenants.status, "active"),
      ),
    );
  return rows.map((row) => row.tenantId);
}

/**
 * Semua keanggotaan aktif personnel, termasuk di Tenant diarsip (cek produk
 * ubah role menjadi staff, Req 6.5).
 */
export async function activeMembershipTenantIds(
  db: Db,
  personnelId: string,
): Promise<string[]> {
  const rows = await db
    .select({ tenantId: tenantMembers.tenantId })
    .from(tenantMembers)
    .where(
      and(
        eq(tenantMembers.personnelId, personnelId),
        eq(tenantMembers.active, true),
      ),
    );
  return rows.map((row) => row.tenantId);
}

/** Kondisi SQL: personnel punya paling banyak 1 keanggotaan aktif di Tenant aktif. */
export function atMostOneActiveMembership(personnelId: string): SQL {
  return sql`(SELECT count(*) FROM tenant_members AS rm JOIN tenants AS rt ON rt.id = rm.tenant_id WHERE rm.personnel_id = ${personnelId} AND rm.active = 1 AND rt.status = 'active') <= 1`;
}

/** Pesan 409 ubah role menjadi staff dengan lebih dari 1 keanggotaan aktif. */
export const STAFF_SINGLE_TENANT_MESSAGE =
  "Staff hanya boleh aktif di satu tim. Nonaktifkan keanggotaan lain dulu.";

// ---------------------------------------------------------------------------
// View

function selectMemberRows(db: Db, tenantId: string, personnelId?: string) {
  return db
    .select({
      member: tenantMembers,
      // Kolom personnel diberi alias: di `db.batch()` D1 mengembalikan baris
      // berkunci nama kolom, jadi `active`, `created_at`, dan `updated_at`
      // personnel akan menimpa milik `tenant_members`.
      person: {
        id: sql<string>`${personnel.id}`.as("person_id"),
        email: personnel.email,
        fullName: personnel.fullName,
        shortName: personnel.shortName,
        role: sql<Personnel["role"]>`${personnel.role}`.as("person_role"),
        active: sql<number>`${personnel.active}`.as("person_active"),
      },
    })
    .from(tenantMembers)
    .innerJoin(personnel, eq(personnel.id, tenantMembers.personnelId))
    .where(
      and(
        ofTenant(tenantMembers.tenantId, tenantId),
        personnelId ? eq(tenantMembers.personnelId, personnelId) : undefined,
      ),
    )
    .orderBy(asc(personnel.fullName), asc(personnel.id));
}

function selectMemberProducts(db: Db, tenantId: string, personnelId?: string) {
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
    .where(
      and(
        ofTenant(personnelProducts.tenantId, tenantId),
        personnelId
          ? eq(personnelProducts.personnelId, personnelId)
          : undefined,
      ),
    )
    .orderBy(asc(products.name));
}

async function loadMemberViews(
  db: Db,
  tenantId: string,
  personnelId?: string,
): Promise<TenantMemberView[]> {
  const [rows, links] = await db.batch([
    selectMemberRows(db, tenantId, personnelId),
    selectMemberProducts(db, tenantId, personnelId),
  ]);
  const byPerson = new Map<string, TenantMemberView["products"]>();
  for (const { personnelId: pid, ...product } of links) {
    const bucket = byPerson.get(pid);
    if (bucket) bucket.push(product);
    else byPerson.set(pid, [product]);
  }
  return rows.map(({ member, person }) => {
    const held = byPerson.get(person.id) ?? [];
    return {
      personnel: {
        id: person.id,
        email: person.email,
        full_name: person.fullName,
        short_name: person.shortName,
        role: person.role,
        active: Number(person.active) === 1,
      },
      active: member.active,
      is_tenant_admin: member.isTenantAdmin,
      product_ids: held.map((p) => p.id),
      products: held,
      created_at: member.createdAt,
      updated_at: member.updatedAt,
    };
  });
}

async function loadMemberView(
  db: Db,
  tenantId: string,
  personnelId: string,
): Promise<TenantMemberView> {
  const [view] = await loadMemberViews(db, tenantId, personnelId);
  if (!view) {
    throw new AppError("not_found", MEMBER_NOT_FOUND);
  }
  return view;
}

// ---------------------------------------------------------------------------
// Operasi Admin_Global

/** Semua keanggotaan Tenant (aktif dan nonaktif) beserta produk Tenant itu. */
export async function listTenantMembers(
  ctx: ServiceCtx,
  tenantId: string,
): Promise<TenantMemberView[]> {
  assertCanManageMembers(ctx.actor);
  await loadTenant(ctx.db, tenantId);
  return loadMemberViews(ctx.db, tenantId);
}

/**
 * Tambah keanggotaan baru atau aktifkan kembali keanggotaan nonaktif
 * (Req 2.1, 2.2, 2.5, 2.11). Satu batch: audit, penugasan produk, lalu tulis
 * keanggotaan dengan `.returning()`, semua dengan guard yang sama.
 */
async function activateMembership(
  ctx: ServiceCtx,
  tenantId: string,
  person: Personnel,
  existing: TenantMember | undefined,
  input: { productIds: string[]; isTenantAdmin: boolean },
): Promise<TenantMemberView> {
  if (!person.active) {
    throw new AppError("validation", "Input tidak valid", {
      personnel_id: "Personnel nonaktif tidak dapat ditambahkan ke tim.",
    });
  }
  await assertMemberProducts(ctx.db, tenantId, person.role, input.productIds);
  if (person.role === "staff") {
    const other = await findActiveElsewhere(ctx.db, person.id, tenantId);
    if (other) throw staffElsewhereError(other);
  }

  const personnelId = person.id;
  const guard = andAll([
    sql`EXISTS (SELECT 1 FROM tenants AS gt WHERE gt.id = ${tenantId} AND gt.status = 'active')`,
    sql`EXISTS (SELECT 1 FROM personnel AS gp WHERE gp.id = ${personnelId} AND gp.active = 1 AND (gp.role <> 'staff' OR NOT ${activeInOtherTenant(personnelId, tenantId)}))`,
    existing
      ? membershipIs(tenantId, personnelId, false)
      : sql`NOT EXISTS (SELECT 1 FROM tenant_members AS nm WHERE nm.tenant_id = ${tenantId} AND nm.personnel_id = ${personnelId})`,
  ]);
  const audit = guardedAuditStatement(
    ctx,
    tenantId,
    "tenant_member",
    personnelId,
    existing ? "update" : "create",
    existing
      ? {
          tenant_id: tenantId,
          personnel_id: personnelId,
          before: { active: false },
          after: {
            active: true,
            is_tenant_admin: input.isTenantAdmin,
            product_ids: input.productIds,
          },
        }
      : {
          after: {
            tenant_id: tenantId,
            personnel_id: personnelId,
            active: true,
            is_tenant_admin: input.isTenantAdmin,
            product_ids: input.productIds,
          },
        },
    guard,
  );
  const links = guardedProductInserts(
    ctx,
    tenantId,
    personnelId,
    input.productIds,
    guard,
  );
  const write = existing
    ? ctx.db
        .update(tenantMembers)
        .set({
          active: true,
          isTenantAdmin: input.isTenantAdmin,
          updatedAt: membershipStamp(ctx, personnelId),
        })
        .where(
          and(
            ofTenant(tenantMembers.tenantId, tenantId),
            eq(tenantMembers.personnelId, personnelId),
            eq(tenantMembers.active, false),
            guard,
          ),
        )
        .returning({ personnelId: tenantMembers.personnelId })
    : ctx.db
        .insert(tenantMembers)
        .select(
          // Urutan kolom sama dengan tabel: tenant_id, personnel_id,
          // is_tenant_admin, active, created_at, updated_at.
          sql`SELECT ${tenantId}, ${personnelId}, ${input.isTenantAdmin ? 1 : 0}, 1, ${ctx.now}, ${membershipStamp(ctx, personnelId)} WHERE ${guard}`,
        )
        .returning({ personnelId: tenantMembers.personnelId });

  const results = await ctx.db.batch([audit, ...links, write] as Batch);
  const written = results.at(-1) as { personnelId: string }[];
  if (written.length === 0) {
    // Guard gagal karena balapan: pesan sama dengan pengecekan awal.
    const tenant = await loadTenant(ctx.db, tenantId);
    if (tenant.status !== "active")
      throw new AppError("conflict", TENANT_ARCHIVED);
    const other = await findActiveElsewhere(ctx.db, personnelId, tenantId);
    if (other && person.role === "staff") throw staffElsewhereError(other);
    throw new AppError("conflict", MEMBERSHIP_CHANGED);
  }
  return loadMemberView(ctx.db, tenantId, personnelId);
}

async function loadPersonnelForMember(
  db: Db,
  personnelId: string,
): Promise<Personnel> {
  const row = await db.query.personnel.findFirst({
    where: eq(personnel.id, personnelId),
  });
  if (!row) {
    throw new AppError("validation", "Input tidak valid", {
      personnel_id: "Personnel tidak ditemukan.",
    });
  }
  return row;
}

/** `POST /tenants/:id/members`: tambah, atau aktifkan kembali, keanggotaan. */
export async function addTenantMember(
  ctx: ServiceCtx,
  tenantId: string,
  input: TenantMemberAddInput,
): Promise<TenantMemberView> {
  assertCanManageMembers(ctx.actor);
  await loadActiveTenantForMembership(ctx.db, tenantId);
  const person = await loadPersonnelForMember(ctx.db, input.personnel_id);
  const existing = await loadMembership(ctx.db, tenantId, person.id);
  if (existing?.active) {
    throw new AppError(
      "conflict",
      "Personnel ini sudah anggota aktif tim ini.",
    );
  }
  // `return await`: promise yang ditolak langsung punya handler, supaya
  // workerd tidak melaporkannya sebagai unhandled rejection.
  return await activateMembership(ctx, tenantId, person, existing, {
    productIds: input.product_ids,
    isTenantAdmin: input.is_tenant_admin,
  });
}

/** Nonaktifkan keanggotaan (Req 2.7, 2.8, 15.2). Sudah nonaktif: tanpa tulisan. */
async function deactivateMembership(
  ctx: ServiceCtx,
  tenantId: string,
  member: TenantMember,
): Promise<TenantMemberView> {
  const personnelId = member.personnelId;
  if (!member.active) {
    return loadMemberView(ctx.db, tenantId, personnelId);
  }
  const open = await countOpenProjects(ctx.db, personnelId, tenantId);
  if (open > 0) throw openProjectsError(open);

  const [audit, update, release] = deactivateMemberStatements(
    ctx,
    tenantId,
    personnelId,
    {
      wasTenantAdmin: member.isTenantAdmin,
      guard: noOpenProjects(personnelId, tenantId),
    },
  );
  const [, updated] = await ctx.db.batch([audit, update, release]);
  if (updated.length === 0) {
    const nowOpen = await countOpenProjects(ctx.db, personnelId, tenantId);
    if (nowOpen > 0) throw openProjectsError(nowOpen);
  }
  return loadMemberView(ctx.db, tenantId, personnelId);
}

/** Beri atau cabut peran Admin_Tenant pada keanggotaan aktif (Req 2.6). */
async function setTenantAdmin(
  ctx: ServiceCtx,
  tenantId: string,
  member: TenantMember,
  isTenantAdmin: boolean,
): Promise<TenantMemberView> {
  const personnelId = member.personnelId;
  if (!member.active) {
    throw new AppError(
      "conflict",
      "Keanggotaan nonaktif. Aktifkan dulu keanggotaannya.",
    );
  }
  if (member.isTenantAdmin === isTenantAdmin) {
    return loadMemberView(ctx.db, tenantId, personnelId);
  }
  const guard = sql`EXISTS (SELECT 1 FROM tenant_members AS am WHERE am.tenant_id = ${tenantId} AND am.personnel_id = ${personnelId} AND am.active = 1 AND am.is_tenant_admin = ${member.isTenantAdmin ? 1 : 0})`;
  const [, updated] = await ctx.db.batch([
    guardedAuditStatement(
      ctx,
      tenantId,
      "tenant_member",
      personnelId,
      "update",
      {
        tenant_id: tenantId,
        personnel_id: personnelId,
        before: { is_tenant_admin: member.isTenantAdmin },
        after: { is_tenant_admin: isTenantAdmin },
      },
      guard,
    ),
    ctx.db
      .update(tenantMembers)
      .set({ isTenantAdmin, updatedAt: membershipStamp(ctx, personnelId) })
      .where(
        and(
          ofTenant(tenantMembers.tenantId, tenantId),
          eq(tenantMembers.personnelId, personnelId),
          guard,
        ),
      )
      .returning({ personnelId: tenantMembers.personnelId }),
  ]);
  if (updated.length === 0) {
    throw new AppError("conflict", MEMBERSHIP_CHANGED);
  }
  return loadMemberView(ctx.db, tenantId, personnelId);
}

/**
 * `PATCH /tenants/:id/members/:personnelId`:
 * - `active: false`: nonaktifkan (409 jika masih ada project open);
 * - `active: true` pada keanggotaan nonaktif: aktifkan kembali dengan aturan
 *   tambah keanggotaan (`product_ids`, `is_tenant_admin`);
 * - `is_tenant_admin` pada keanggotaan aktif: beri atau cabut Admin_Tenant
 *   (keanggotaan nonaktif 409);
 * - `product_ids` pada keanggotaan aktif ditolak 400, karena penugasan diubah
 *   lewat `PUT /personnel/:id/products`.
 */
export async function updateTenantMember(
  ctx: ServiceCtx,
  tenantId: string,
  personnelId: string,
  patch: TenantMemberUpdateInput,
): Promise<TenantMemberView> {
  assertCanManageMembers(ctx.actor);
  await loadTenant(ctx.db, tenantId);
  const member = await loadMembership(ctx.db, tenantId, personnelId);
  if (!member) {
    throw new AppError("not_found", MEMBER_NOT_FOUND);
  }

  // `return await` di bawah: lihat `addTenantMember`.
  if (patch.active === false) {
    return await deactivateMembership(ctx, tenantId, member);
  }
  if (patch.active === true && !member.active) {
    await loadActiveTenantForMembership(ctx.db, tenantId);
    const person = await loadPersonnelForMember(ctx.db, personnelId);
    return await activateMembership(ctx, tenantId, person, member, {
      productIds: patch.product_ids ?? [],
      isTenantAdmin: patch.is_tenant_admin ?? false,
    });
  }
  if (patch.product_ids !== undefined) {
    throw new AppError("validation", "Input tidak valid", {
      product_ids: PRODUCT_ASSIGN_MESSAGE,
    });
  }
  if (patch.is_tenant_admin !== undefined) {
    return await setTenantAdmin(ctx, tenantId, member, patch.is_tenant_admin);
  }
  return loadMemberView(ctx.db, tenantId, personnelId);
}
