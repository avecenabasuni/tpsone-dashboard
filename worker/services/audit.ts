// Penulisan `audit_log`.
//
// `auditStatement` TIDAK mengeksekusi query. Ia mengembalikan statement Drizzle
// yang harus dimasukkan ke `ctx.db.batch([...])` yang sama dengan penulisan
// datanya, supaya data, relasi, dan jejak audit atomik (D1 tidak punya
// transaksi interaktif).
import { getTableColumns, type SQL, sql } from "drizzle-orm";
import { schema } from "../db/client";
import type { ServiceCtx } from "./context";

/** Aksi yang dicatat. Sama dengan nilai enum di `audit_log.action`. */
export type AuditAction = "create" | "update" | "delete" | "merge" | "read";

/**
 * @param tenantId Tenant terkait entri ini (Tenant data untuk Data_Per_Tenant),
 *   atau `null` untuk perubahan global. Wajib diisi supaya setiap pemanggil
 *   memutuskan Tenant audit-nya (MT-7).
 * @param entity nama entitas, misalnya `personnel` atau `product`.
 * @param entityId id entitas yang berubah.
 * @param changes ringkasan perubahan (snapshot atau diff before/after). Jangan
 *   memasukkan token, isi email, atau output tool lengkap.
 * @param computed nilai yang dihitung SQL saat statement ini dijalankan, lalu
 *   ditambahkan ke `changes` (key = nama field, value = ekspresi SQL). Dipakai
 *   supaya angka seperti jumlah project yang dipindah dibaca di dalam batch
 *   yang sama dengan penulisannya.
 */
export function auditStatement(
  ctx: ServiceCtx,
  tenantId: string | null,
  entity: string,
  entityId: string,
  action: AuditAction,
  changes: Record<string, unknown>,
  computed?: Record<string, SQL>,
) {
  return ctx.db
    .insert(schema.auditLog)
    .values(
      auditValues(ctx, tenantId, entity, entityId, action, changes, computed),
    );
}

/**
 * Sama seperti `auditStatement`, tetapi baris audit hanya ditulis jika `guard`
 * bernilai benar saat statement dijalankan. Pasangkan dengan UPDATE yang
 * memakai guard yang sama di batch yang sama, supaya data dan audit sama-sama
 * tertulis atau sama-sama batal.
 */
export function guardedAuditStatement(
  ctx: ServiceCtx,
  tenantId: string | null,
  entity: string,
  entityId: string,
  action: AuditAction,
  changes: Record<string, unknown>,
  guard: SQL,
  computed?: Record<string, SQL>,
) {
  const values = auditValues(
    ctx,
    tenantId,
    entity,
    entityId,
    action,
    changes,
    computed,
  );
  // Insert-select mengirim semua kolom tabel sesuai urutan definisinya, jadi
  // nilai di SELECT disusun dari `getTableColumns`, bukan urutan tulisan tangan.
  const columns = Object.keys(getTableColumns(schema.auditLog)) as Array<
    keyof typeof values
  >;
  return ctx.db.insert(schema.auditLog).select(
    sql`select ${sql.join(
      columns.map((column) => sql`${values[column]}`),
      sql`, `,
    )} where ${guard}`,
  );
}

function auditValues(
  ctx: ServiceCtx,
  tenantId: string | null,
  entity: string,
  entityId: string,
  action: AuditAction,
  changes: Record<string, unknown>,
  computed?: Record<string, SQL>,
) {
  const json = JSON.stringify(changes);
  const entries = Object.entries(computed ?? {});
  const changesJson: string | SQL =
    entries.length === 0
      ? json
      : sql`json_set(${json}, ${sql.join(
          entries.flatMap(([key, expr]) => [sql`${`$.${key}`}`, expr]),
          sql`, `,
        )})`;
  return {
    id: crypto.randomUUID(),
    actorPersonnelId: ctx.actor.personnelId,
    source: ctx.source,
    entity,
    entityId,
    action,
    changesJson,
    at: ctx.now,
    tenantId,
  };
}

/**
 * Log akses AI ke mailbox atau kalender orang lain (design.md, Gmail: Log
 * akses; Req 10.15). Satu baris per panggilan tool, tanpa isi email.
 */
export async function recordGoogleAccess(
  ctx: ServiceCtx,
  ownerPersonnelId: string,
  changes: Record<string, unknown>,
): Promise<void> {
  await auditStatement(
    ctx,
    null,
    "google_access",
    ownerPersonnelId,
    "read",
    changes,
  );
}
