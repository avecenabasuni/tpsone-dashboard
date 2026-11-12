// Rekap perubahan data per personnel dari `audit_log` (siapa input apa, kapan).
//
// Dipakai tool AI `recent_changes` untuk pertanyaan seperti "siapa yang sudah
// input data hari ini". Hanya hitungan yang dikembalikan; `changes_json` tidak
// dibaca. Entitas dibatasi ke data kerja tim, supaya perubahan admin (personnel,
// settings, master data) dan pengirim saran tidak terbuka ke semua user.
import { and, count, eq, gte, inArray, lt, max } from "drizzle-orm";
import { addDays, type IsoDate, jakartaDayStartMs } from "../../shared/dates";
import { schema } from "../db/client";
import type { ServiceCtx } from "./context";

const { auditLog } = schema;

/** Entitas `audit_log` yang dihitung sebagai "input data". */
export const RECENT_CHANGE_ENTITIES = [
  "project",
  "project_stage",
  "activity",
  "certification",
] as const;

export type RecentChangeEntity = (typeof RECENT_CHANGE_ENTITIES)[number];

export type RecentChangeRow = {
  actorId: string;
  entity: RecentChangeEntity;
  action: "create" | "update" | "delete" | "merge";
  source: "manual" | "ai";
  count: number;
  /** Epoch ms perubahan terakhir di grup ini. */
  lastAt: number;
};

/**
 * Jumlah perubahan per actor, entitas, aksi, dan source pada rentang tanggal
 * bisnis `from`..`to` (inklusif, Asia/Jakarta). Satu query.
 */
export async function summarizeRecentChanges(
  ctx: ServiceCtx,
  input: { from: IsoDate; to: IsoDate; actorId?: string },
): Promise<RecentChangeRow[]> {
  const start = jakartaDayStartMs(input.from);
  const end = jakartaDayStartMs(addDays(input.to, 1));
  const filters = [
    gte(auditLog.at, start),
    lt(auditLog.at, end),
    inArray(auditLog.entity, [...RECENT_CHANGE_ENTITIES]),
  ];
  if (input.actorId) filters.push(eq(auditLog.actorPersonnelId, input.actorId));

  const rows = await ctx.db
    .select({
      actorId: auditLog.actorPersonnelId,
      entity: auditLog.entity,
      action: auditLog.action,
      source: auditLog.source,
      count: count(),
      lastAt: max(auditLog.at),
    })
    .from(auditLog)
    .where(and(...filters))
    .groupBy(
      auditLog.actorPersonnelId,
      auditLog.entity,
      auditLog.action,
      auditLog.source,
    );

  return rows.map((row) => ({
    actorId: row.actorId,
    entity: row.entity as RecentChangeEntity,
    action: row.action,
    source: row.source,
    count: row.count,
    lastAt: row.lastAt ?? start,
  }));
}
