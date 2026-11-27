// Keanggotaan Tenant (design.md multi-tenant, "Siklus hidup keanggotaan dan
// Tenant"). Isi Tahap_1 saja: stamp `updated_at` dan keanggotaan Tenant_Pertama
// otomatis (MT-15). Pengelolaan keanggotaan lewat Settings > Tim ditambahkan di
// Tahap_2.
//
// Semua fungsi di sini mengembalikan statement Drizzle untuk dimasukkan ke
// `db.batch()` pemanggil, supaya keanggotaan, data personnel, dan audit-nya
// tertulis atau gagal bersama.
import { and, eq, type SQL, sql } from "drizzle-orm";
import { FIRST_TENANT_ID } from "../../shared/tenant";
import { schema } from "../db/client";
import { guardedAuditStatement } from "./audit";
import type { ServiceCtx } from "./context";

const { tenantMembers } = schema;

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
 * (contoh: resign manager yang aktif di beberapa Tenant di Tahap_2). Dihitung
 * sekali di service dari keanggotaan yang dimuat sebelum batch, lalu dikirim
 * sebagai satu parameter, supaya tidak bergantung pada subquery korelasi yang
 * bisa membaca baris yang sudah diubah statement yang sama.
 */
export function membershipStampValue(
  now: number,
  maxUpdatedAt: number | null,
): number {
  return Math.max(now, (maxUpdatedAt ?? 0) + 1);
}

/**
 * Tenant keanggotaan otomatis personnel baru dan yang diaktifkan kembali di
 * Tahap_1 (MT-15). Dipakai `personnel.ts` untuk memvalidasi produk personnel
 * baru. Dihapus bersama keanggotaan otomatis di Tahap_2 (task 22).
 */
export const AUTO_MEMBERSHIP_TENANT_ID = FIRST_TENANT_ID;

/** `EXISTS` keanggotaan aktif personnel di Tenant_Pertama. */
function activeFirstMembership(personnelId: string): SQL {
  return sql`EXISTS (SELECT 1 FROM ${tenantMembers} WHERE ${tenantMembers.tenantId} = ${FIRST_TENANT_ID} AND ${tenantMembers.personnelId} = ${personnelId} AND ${tenantMembers.active} = 1)`;
}

function andGuard(guard: SQL | undefined, condition: SQL): SQL {
  return guard ? sql`(${guard}) AND ${condition}` : condition;
}

/**
 * Keanggotaan aktif Tenant_Pertama untuk personnel baru atau yang diaktifkan
 * kembali (Req 19.8, Tahap_1):
 *
 * ```sql
 * INSERT INTO tenant_members (...) SELECT 'tnt_tps1', :p, 0, 1, :now, <stamp> WHERE <guard>
 * ON CONFLICT (tenant_id, personnel_id) DO UPDATE SET active = 1, updated_at = excluded.updated_at
 * ```
 *
 * ditambah audit `tenant_member` ber-Tenant `tnt_tps1`. Audit ditaruh sebelum
 * upsert dan hanya ditulis jika keanggotaan belum aktif, jadi mengaktifkan
 * keanggotaan yang sudah aktif tidak menulis audit. `guard` opsional dipakai
 * jika batch pemanggil punya guard sendiri (contoh: guard admin terakhir).
 */
export function firstTenantMembershipStatement(
  ctx: ServiceCtx,
  personnelId: string,
  options: { action: "create" | "update"; guard?: SQL },
) {
  const audit = guardedAuditStatement(
    ctx,
    FIRST_TENANT_ID,
    "tenant_member",
    personnelId,
    options.action,
    options.action === "create"
      ? {
          after: {
            tenant_id: FIRST_TENANT_ID,
            personnel_id: personnelId,
            active: true,
            is_tenant_admin: false,
          },
        }
      : {
          tenant_id: FIRST_TENANT_ID,
          personnel_id: personnelId,
          before: { active: false },
          after: { active: true },
        },
    andGuard(options.guard, sql`NOT ${activeFirstMembership(personnelId)}`),
  );
  // Urutan kolom SELECT sama dengan urutan kolom tabel `tenant_members`.
  const upsert = ctx.db
    .insert(tenantMembers)
    .select(
      sql`SELECT ${FIRST_TENANT_ID}, ${personnelId}, 0, 1, ${ctx.now}, ${membershipStamp(ctx, personnelId)} WHERE ${options.guard ?? sql`1`}`,
    )
    .onConflictDoUpdate({
      target: [tenantMembers.tenantId, tenantMembers.personnelId],
      set: { active: true, updatedAt: sql`excluded.updated_at` },
    });
  return [audit, upsert] as const;
}

/**
 * Nonaktifkan keanggotaan Tenant_Pertama saat personnel resign (Tahap_1):
 * `active = 0`, `is_tenant_admin = 0`, `updated_at` = stamp, hanya jika masih
 * aktif. Penugasan produk tidak dilepas di Tahap_1 (Req 19.7). Audit ditaruh
 * sebelum update dan hanya ditulis jika keanggotaan masih aktif.
 */
export function deactivateFirstTenantMembershipStatements(
  ctx: ServiceCtx,
  personnelId: string,
  guard?: SQL,
) {
  const audit = guardedAuditStatement(
    ctx,
    FIRST_TENANT_ID,
    "tenant_member",
    personnelId,
    "update",
    {
      tenant_id: FIRST_TENANT_ID,
      personnel_id: personnelId,
      before: { active: true },
      after: { active: false, is_tenant_admin: false },
    },
    andGuard(guard, activeFirstMembership(personnelId)),
  );
  const conditions = [
    eq(tenantMembers.tenantId, FIRST_TENANT_ID),
    eq(tenantMembers.personnelId, personnelId),
    eq(tenantMembers.active, true),
  ];
  if (guard) conditions.push(guard);
  const update = ctx.db
    .update(tenantMembers)
    .set({
      active: false,
      isTenantAdmin: false,
      updatedAt: membershipStamp(ctx, personnelId),
    })
    .where(and(...conditions));
  return [audit, update] as const;
}
