// Penulisan `audit_log`.
//
// `auditStatement` TIDAK mengeksekusi query. Ia mengembalikan statement Drizzle
// yang harus dimasukkan ke `ctx.db.batch([...])` yang sama dengan penulisan
// datanya, supaya data, relasi, dan jejak audit atomik (D1 tidak punya
// transaksi interaktif).
import { type SQL, sql } from "drizzle-orm";
import { schema } from "../db/client";
import type { ServiceCtx } from "./context";

/** Aksi yang dicatat. Sama dengan nilai enum di `audit_log.action`. */
export type AuditAction = "create" | "update" | "delete" | "merge";

/**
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
  return ctx.db.insert(schema.auditLog).values({
    id: crypto.randomUUID(),
    actorPersonnelId: ctx.actor.personnelId,
    source: ctx.source,
    entity,
    entityId,
    action,
    changesJson,
    at: ctx.now,
  });
}
