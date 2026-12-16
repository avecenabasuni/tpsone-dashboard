// Helper filter Tenant (design.md multi-tenant, "Helper filter tenant").
//
// Satu-satunya tempat kondisi `tenant_id` disusun (MT-5). Test arsitektur
// (`test/unit/tenant-architecture.test.ts`) memastikan `json_each(` tidak
// ditulis di service lain. Filter memakai `IN (SELECT value FROM json_each(?))`
// dengan satu bound parameter berisi JSON array (MT-4), jadi jumlah Tenant
// tidak menghabiskan anggaran 100 bound parameter per query.
//
// Aturan pemakaian:
// - Setiap query baca Data_Per_Tenant memakai `inSelectedTenants`.
// - Insert Data_Per_Tenant mengisi `tenantId` dari `resolveWriteTenant` (data
//   baru) atau dari baris induk yang sudah dimuat lewat scope.
// - Update dan delete didahului pemuatan by-id dalam scope, lalu
//   `WHERE id = ? AND tenant_id = ?`. Patch bertipe `NoTenantUpdate`.
import { and, eq, type SQL, sql } from "drizzle-orm";
import type { SQLiteColumn } from "drizzle-orm/sqlite-core";
import type { TenantRole, TenantScope } from "../../shared/types";
import { schema } from "../db/client";
import { AppError } from "../errors";
import type { ServiceCtx } from "./context";

const { personnel, tenantMembers, tenants } = schema;

/** `column IN (SELECT value FROM json_each(?))` untuk daftar Tenant tertentu. */
export function inTenants(column: SQLiteColumn, tenantIds: string[]): SQL {
  return sql`${column} IN (SELECT value FROM json_each(${JSON.stringify(tenantIds)}))`;
}

/**
 * Filter jangkauan organisasi (RBAC hierarki): `column` berisi ID personnel
 * pemilik data dan harus masuk jangkauan actor. `undefined` = tanpa batas
 * (admin), sehingga aman dipakai langsung di `and(...)`.
 * - GM: semua kecuali milik admin.
 * - Staff/SPV/manager: diri sendiri dan seluruh bawahan.
 */
export function inReach(
  ctx: ServiceCtx,
  column: SQLiteColumn | SQL,
): SQL | undefined {
  const reach = ctx.org.reach;
  switch (reach.kind) {
    case "all":
      return undefined;
    case "non_admin":
      return reach.adminIds.length === 0
        ? undefined
        : sql`${column} NOT IN (SELECT value FROM json_each(${JSON.stringify(reach.adminIds)}))`;
    case "ids":
      return sql`${column} IN (SELECT value FROM json_each(${JSON.stringify(reach.ids)}))`;
  }
}

/**
 * Personnel ber-role `admin` hanya terlihat oleh admin. `column` berisi ID
 * personnel; `undefined` untuk admin.
 */
export function hideAdminsFromNonAdmin(
  ctx: ServiceCtx,
  column: SQLiteColumn,
): SQL | undefined {
  if (ctx.actor.isAdmin) return undefined;
  return sql`${column} NOT IN (SELECT ap.id FROM personnel AS ap WHERE ap.role = 'admin')`;
}

/**
 * Project (`projectIdColumn`) terlihat oleh actor: punya divisi di
 * Pilihan_Tenant yang owner-nya masuk jangkauan actor (`inReach`). Project
 * bersama terlihat dari setiap divisi yang ikut, dengan owner divisi itu.
 * Pengganti `inSelectedTenants(projects.tenantId)` + `inReach(projects.ownerId)`.
 */
export function projectVisible(
  ctx: ServiceCtx,
  projectIdColumn: SQLiteColumn,
): SQL {
  const reach = inReach(ctx, sql`pd.owner_id`);
  return sql`EXISTS (SELECT 1 FROM project_divisions AS pd WHERE pd.project_id = ${projectIdColumn} AND pd.tenant_id IN (SELECT value FROM json_each(${JSON.stringify(ctx.tenants.selected)}))${reach ? sql` AND ${reach}` : sql``})`;
}

/** `column` ada di Pilihan_Tenant request ini. */
export function inSelectedTenants(ctx: ServiceCtx, column: SQLiteColumn): SQL {
  return inTenants(column, ctx.tenants.selected);
}

/**
 * `column = tenantId` untuk satu Tenant. Dipakai di update dan delete setelah
 * pemuatan by-id dalam scope (`WHERE id = ? AND tenant_id = ?`).
 */
export function ofTenant(column: SQLiteColumn, tenantId: string): SQL {
  return eq(column, tenantId);
}

/** Lempar `not_found` jika Tenant tidak ada di Pilihan_Tenant (Req 3.3). */
export function assertTenantSelected(
  ctx: ServiceCtx,
  tenantId: string,
  notFoundMessage: string,
): void {
  if (!ctx.tenants.selected.includes(tenantId)) {
    throw new AppError("not_found", notFoundMessage);
  }
}

function chooseTenantError(): AppError {
  return new AppError("validation", "Input tidak valid", {
    tenant_id: "Pilih tim.",
  });
}

/**
 * Tenant untuk data baru (Req 7.1, 7.3, 7.5):
 * - `requested` diisi: wajib ada di Pilihan_Tenant, selain itu 400 field `tenant_id`.
 * - `requested` kosong dan Pilihan_Tenant berisi 1: Tenant itu.
 * - `requested` kosong dan Pilihan_Tenant berisi lebih dari 1: 400 "Pilih tim."
 */
export function resolveWriteTenant(
  ctx: ServiceCtx,
  requested: string | undefined,
): string {
  const selected = ctx.tenants.selected;
  if (requested !== undefined && requested !== "") {
    if (!selected.includes(requested)) throw chooseTenantError();
    return requested;
  }
  const only = selected.length === 1 ? selected[0] : undefined;
  if (only === undefined) throw chooseTenantError();
  return only;
}

/** Peran actor di satu Tenant, dari keanggotaan aktif di `TenantScope`. */
export function roleInScope(scope: TenantScope, tenantId: string): TenantRole {
  const membership = scope.memberships.find((m) => m.tenantId === tenantId);
  if (!membership) return "none";
  return membership.isTenantAdmin ? "tenant_admin" : "member";
}

/** Peran actor di satu Tenant, dari keanggotaan aktif di `ctx.tenants`. */
export function roleIn(ctx: ServiceCtx, tenantId: string): TenantRole {
  return roleInScope(ctx.tenants, tenantId);
}

/**
 * Subquery `(SELECT personnel_id ...)` berisi personnel yang menjadi Anggota
 * aktif salah satu Tenant aktif di `tenantIds`. Pakai dengan
 * `sql\`${column} IN ${activeMembersOf(ids)}\``.
 */
export function activeMembersOf(tenantIds: string[]): SQL {
  return sql`(SELECT tm.personnel_id FROM tenant_members AS tm JOIN tenants AS t ON t.id = tm.tenant_id WHERE tm.active = 1 AND t.status = 'active' AND tm.tenant_id IN (SELECT value FROM json_each(${JSON.stringify(tenantIds)})))`;
}

/**
 * Pasangan (tenant_id, personnel_id) keanggotaan aktif di Tenant aktif dalam
 * Pilihan_Tenant. Berupa query builder, supaya bisa dipakai sebagai statement
 * di `db.batch()` (laporan: baris per TPS).
 */
export function activeMembershipsInSelection(ctx: ServiceCtx) {
  return ctx.db
    .select({
      tenantId: tenantMembers.tenantId,
      personnelId: tenantMembers.personnelId,
    })
    .from(tenantMembers)
    .innerJoin(tenants, eq(tenants.id, tenantMembers.tenantId))
    .where(
      and(
        eq(tenantMembers.active, true),
        eq(tenants.status, "active"),
        inSelectedTenants(ctx, tenantMembers.tenantId),
      ),
    );
}

/**
 * Pilihan_Tenant untuk Dashboard Saya (MT-11): Tenant terpilih tempat actor
 * menjadi Anggota aktif. Kosong jika tidak ada irisan (hanya mungkin untuk
 * Admin_Global).
 */
export function selectedMemberTenantIds(ctx: ServiceCtx): string[] {
  const memberOf = new Set(ctx.tenants.memberships.map((m) => m.tenantId));
  return ctx.tenants.selected.filter((id) => memberOf.has(id));
}

/**
 * Kondisi `audit_log` untuk `recent_changes` (Req 13.3, MT-8): entri
 * Data_Per_Tenant (`tenantEntities`) dengan `tenant_id` di Pilihan_Tenant,
 * ditambah entri sertifikasi (tanpa Tenant) yang actor-nya Anggota aktif Tenant
 * terpilih.
 */
export function inSelectedTenantsAudit(
  ctx: ServiceCtx,
  columns: {
    entity: SQLiteColumn;
    tenantId: SQLiteColumn;
    actorPersonnelId: SQLiteColumn;
  },
  tenantEntities: readonly string[],
): SQL {
  const entities = sql.join(
    tenantEntities.map((entity) => sql`${entity}`),
    sql`, `,
  );
  return sql`((${columns.entity} IN (${entities}) AND ${inSelectedTenants(ctx, columns.tenantId)}) OR (${columns.entity} = 'certification' AND ${columns.actorPersonnelId} IN ${activeMembersOf(ctx.tenants.selected)}))`;
}

/**
 * Subquery `(SELECT personnel_id ...)` berisi personnel yang punya keanggotaan
 * (aktif maupun nonaktif) di salah satu `tenantIds`. Dipakai supaya nama
 * Anggota nonaktif tetap tersedia untuk data lama (Req 2.9).
 */
export function membersOf(tenantIds: string[]): SQL {
  return sql`(SELECT tm.personnel_id FROM tenant_members AS tm WHERE tm.tenant_id IN (SELECT value FROM json_each(${JSON.stringify(tenantIds)})))`;
}

/**
 * Kondisi untuk baris `tenant_members` (tabel tanpa alias) yang membuat
 * sertifikasi pemiliknya terlihat dari Pilihan_Tenant (Req 8.2): personnel
 * aktif dengan keanggotaan aktif di Tenant terpilih, atau personnel nonaktif
 * yang Keanggotaan_Terakhir-nya (`updated_at` terbaru, lalu `tenant_id`
 * terkecil) ada di Tenant terpilih.
 */
function visibleCertOwnerCondition(ctx: ServiceCtx): SQL {
  const selected = JSON.stringify(ctx.tenants.selected);
  return sql`${tenantMembers.tenantId} IN (SELECT value FROM json_each(${selected})) AND ((${personnel.active} = 1 AND ${tenantMembers.active} = 1) OR (${personnel.active} = 0 AND ${tenantMembers.tenantId} = (SELECT lm.tenant_id FROM tenant_members AS lm WHERE lm.personnel_id = ${tenantMembers.personnelId} ORDER BY lm.updated_at DESC, lm.tenant_id ASC LIMIT 1)))`;
}

/**
 * Pasangan (personnel_id, tenant_id) pemilik sertifikasi yang terlihat dari
 * Pilihan_Tenant. Berupa query builder, supaya bisa dipakai sebagai statement
 * di `db.batch()` untuk mengisi `CertificationView.tenants`.
 */
export function visibleCertOwnerTenants(ctx: ServiceCtx) {
  return ctx.db
    .select({
      personnelId: tenantMembers.personnelId,
      tenantId: tenantMembers.tenantId,
    })
    .from(tenantMembers)
    .innerJoin(personnel, eq(personnel.id, tenantMembers.personnelId))
    .where(visibleCertOwnerCondition(ctx));
}

/** `column IN (SELECT personnel_id FROM <visibleCertOwnerTenants>)`. */
export function inVisibleCertOwners(
  ctx: ServiceCtx,
  column: SQLiteColumn,
): SQL {
  return sql`${column} IN (SELECT ${tenantMembers.personnelId} FROM ${tenantMembers} INNER JOIN ${personnel} ON ${personnel.id} = ${tenantMembers.personnelId} WHERE ${visibleCertOwnerCondition(ctx)})`;
}

/**
 * Lempar 400 field `field` jika personnel bukan Anggota aktif Tenant aktif itu
 * (Req 2.10). `staffOnly` mewajibkan role `staff` (pemilik project, Req 7.6).
 */
export async function assertActiveMember(
  ctx: ServiceCtx,
  tenantId: string,
  personnelId: string,
  options: { field: string; staffOnly: boolean },
): Promise<void> {
  const conditions = [
    eq(tenantMembers.tenantId, tenantId),
    eq(tenantMembers.personnelId, personnelId),
    eq(tenantMembers.active, true),
    eq(tenants.status, "active"),
    eq(personnel.active, true),
  ];
  if (options.staffOnly) conditions.push(eq(personnel.role, "staff"));

  const rows = await ctx.db
    .select({ personnelId: tenantMembers.personnelId })
    .from(tenantMembers)
    .innerJoin(personnel, eq(personnel.id, tenantMembers.personnelId))
    .innerJoin(tenants, eq(tenants.id, tenantMembers.tenantId))
    .where(and(...conditions))
    .limit(1);
  if (rows.length === 0) {
    throw new AppError("validation", "Input tidak valid", {
      [options.field]: options.staffOnly
        ? "Pemilik harus staff aktif tim ini."
        : "Bukan anggota aktif tim ini.",
    });
  }
}

/**
 * Tipe patch update tanpa `tenantId`: Tenant data tidak pernah berubah setelah
 * insert (Req 7.7).
 */
export type NoTenantUpdate<T> = Omit<T, "tenantId"> & { tenantId?: never };
