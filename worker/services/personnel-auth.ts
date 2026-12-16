// Query personnel untuk autentikasi (allowlist login dan middleware session).
//
// Berjalan sebelum ada actor, jadi tidak memakai `ServiceCtx`.
import { and, eq, inArray } from "drizzle-orm";
import type { OrgNode } from "../../shared/org";
import type { TenantDivision } from "../../shared/tenant";
import { type Db, schema } from "../db/client";
import type { Personnel } from "../db/schema";

const { personnel, user, tenants, tenantMembers, personnelTenantSelections } =
  schema;

/** Cari personnel lewat email. Email dinormalisasi ke huruf kecil. */
export async function findPersonnelByEmail(
  db: Db,
  email: string,
): Promise<Personnel | null> {
  const row = await db.query.personnel.findFirst({
    where: eq(personnel.email, email.trim().toLowerCase()),
  });
  return row ?? null;
}

/** Cari personnel yang tertaut ke user Better Auth (`personnel.user_id`). */
export async function findPersonnelByUserId(
  db: Db,
  userId: string,
): Promise<Personnel | null> {
  const row = await db.query.personnel.findFirst({
    where: eq(personnel.userId, userId),
  });
  return row ?? null;
}

/** Data session satu user: personnel dan bahan `TenantScope`. */
export type SessionData = {
  person: Personnel | null;
  /** Keanggotaan aktif di Tenant aktif. */
  memberships: { tenantId: string; isTenantAdmin: boolean }[];
  /** Semua Tenant aktif. Hanya dipakai jika actor Admin_Global. */
  activeTenants: { id: string; name: string; division: TenantDivision }[];
  /** Pilihan_Tenant tersimpan (belum dibersihkan). */
  storedSelection: string[];
  /** Semua personnel (aktif dan nonaktif) untuk menghitung jangkauan organisasi. */
  orgNodes: OrgNode[];
};

/**
 * Muat personnel, keanggotaan aktif di Tenant aktif, Tenant aktif, dan
 * Pilihan_Tenant tersimpan dalam satu `db.batch()` (satu query D1, sama dengan
 * pemuatan personnel saja). Keanggotaan dan pilihan dicari lewat subquery
 * `personnel.user_id`, jadi tidak perlu menunggu hasil query personnel.
 */
export async function loadSessionData(
  db: Db,
  userId: string,
): Promise<SessionData> {
  const personnelIdOfUser = db
    .select({ id: personnel.id })
    .from(personnel)
    .where(eq(personnel.userId, userId));

  const [people, memberships, activeTenants, selections, orgNodes] =
    await db.batch([
      db.select().from(personnel).where(eq(personnel.userId, userId)).limit(1),
      db
        .select({
          tenantId: tenantMembers.tenantId,
          isTenantAdmin: tenantMembers.isTenantAdmin,
        })
        .from(tenantMembers)
        .innerJoin(tenants, eq(tenants.id, tenantMembers.tenantId))
        .where(
          and(
            inArray(tenantMembers.personnelId, personnelIdOfUser),
            eq(tenantMembers.active, true),
            eq(tenants.status, "active"),
          ),
        ),
      db
        .select({
          id: tenants.id,
          name: tenants.name,
          division: tenants.division,
        })
        .from(tenants)
        .where(eq(tenants.status, "active")),
      db
        .select({ tenantId: personnelTenantSelections.tenantId })
        .from(personnelTenantSelections)
        .where(
          inArray(personnelTenantSelections.personnelId, personnelIdOfUser),
        ),
      db
        .select({
          id: personnel.id,
          supervisorId: personnel.supervisorId,
          role: personnel.role,
        })
        .from(personnel),
    ]);

  return {
    person: people[0] ?? null,
    memberships,
    activeTenants,
    storedSelection: selections.map((s) => s.tenantId),
    orgNodes,
  };
}

/**
 * Cari personnel milik user lewat email user. Dipakai saat pembuatan session,
 * ketika `personnel.user_id` mungkin belum terisi.
 */
export async function findPersonnelForUser(
  db: Db,
  userId: string,
): Promise<Personnel | null> {
  const rows = await db
    .select({ personnel })
    .from(user)
    .innerJoin(personnel, eq(personnel.email, user.email))
    .where(eq(user.id, userId))
    .limit(1);
  return rows[0]?.personnel ?? null;
}

/** Tautkan `personnel.user_id` ke user Better Auth. Idempoten. */
export async function linkPersonnelToUser(
  db: Db,
  personnelId: string,
  userId: string,
): Promise<void> {
  await db
    .update(personnel)
    .set({ userId })
    .where(eq(personnel.id, personnelId));
}
