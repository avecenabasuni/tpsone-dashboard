// Aturan stage yang dipakai bersama oleh service stage (`stages.ts`) dan service
// project (`projects.ts`). Modul ini TIDAK boleh mengimpor `projects.ts` atau
// `stages.ts`, supaya tidak ada import melingkar.
//
// Cache `current_stage` dan `is_closed` di `projects` dihitung di SQL dari baris
// `project_stages` di dalam batch yang sama (lihat `projectCacheStatement`).
import { and, eq, inArray, sql } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import { todayJakarta } from "../../shared/dates";
import {
  isCloseStage,
  STAGE_KEYS,
  STAGES,
  type StageKey,
  stageOf,
} from "../../shared/stages";
import type { ProjectStageView } from "../../shared/types";
import { chunkRows } from "../db/bulk";
import { schema } from "../db/client";
import { isUniqueConstraintError } from "../db/errors";
import { AppError } from "../errors";
import { auditStatement } from "./audit";
import type { ServiceCtx } from "./context";
import { ofTenant } from "./tenant-scope";

const { projects, projectStages } = schema;

const AUDIT_ENTITY = "project_stage";

/**
 * Stage penutup harus menjadi event terakhir: tanggalnya tidak boleh lebih
 * awal dari stage lain. `events` adalah daftar stage sesudah perubahan.
 * Tanggal yang sama boleh, karena stage penutup menang lewat `order`.
 */
export function assertCloseIsLast(
  events: { stage: StageKey; date: string }[],
): void {
  const closing = events.find((row) => isCloseStage(row.stage));
  if (!closing) {
    return;
  }
  const later = events.find(
    (row) => !isCloseStage(row.stage) && row.date > closing.date,
  );
  if (later) {
    throw new AppError(
      "conflict",
      `Tanggal ${stageOf(closing.stage).label} (${closing.date}) tidak boleh lebih awal dari ${stageOf(later.stage).label} (${later.date}). Ubah salah satu tanggalnya.`,
    );
  }
}

/** `order` stage sebagai ekspresi SQL, untuk memilih stage pada tanggal yang sama. */
export const stageOrderSql = sql`CASE ps.stage ${sql.join(
  STAGES.map((stage) => sql`WHEN ${stage.key} THEN ${stage.order}`),
  sql` `,
)} END`;

export const closeStageKeysSql = sql.join(
  STAGE_KEYS.filter(isCloseStage).map((key) => sql`${key}`),
  sql`, `,
);

/**
 * Cache project dihitung dari baris `project_stages` saat statement ini
 * dijalankan di dalam batch, dengan aturan yang sama seperti
 * `deriveStageState` (tanggal terbaru, lalu `order` tertinggi; closed jika ada
 * stage penutup). Test `expectCacheConsistent` memastikan keduanya sama.
 *
 * `tenantId` adalah Tenant project yang sudah dimuat lewat scope, dan ikut di
 * `WHERE` (`id = ? AND tenant_id = ?`).
 */
export function projectCacheStatement(
  ctx: ServiceCtx,
  projectId: string,
  tenantId: string,
) {
  return ctx.db
    .update(projects)
    .set({
      currentStage: sql`(SELECT ps.stage FROM project_stages ps WHERE ps.project_id = ${projectId} ORDER BY ps.date DESC, ${stageOrderSql} DESC LIMIT 1)`,
      isClosed: sql`EXISTS (SELECT 1 FROM project_stages ps WHERE ps.project_id = ${projectId} AND ps.stage IN (${closeStageKeysSql}))`,
      updatedAt: ctx.now,
    })
    .where(
      and(eq(projects.id, projectId), ofTenant(projects.tenantId, tenantId)),
    );
}

/**
 * Statement untuk menyamakan stage project dengan daftar `stageKeys` dari form.
 * - Stage yang baru dicentang dicatat dengan tanggal hari ini (Asia/Jakarta).
 * - Stage yang tidak dicentang dihapus.
 * - Stage yang tetap dicentang tidak diubah tanggalnya.
 *
 * Statement dikembalikan supaya dijalankan di `db.batch()` yang sama dengan
 * penulisan project, sehingga cache dan audit ikut atomik. Array kosong berarti
 * tidak ada perubahan. Melempar 409 jika project sudah ditutup dan stage
 * penutup tetap dicentang, lalu stage non-final ikut ditambah.
 *
 * @param tenantId Tenant pemilik project. Stage baru dan audit-nya memakai
 *   Tenant ini (Req 7.8).
 * @param existing stage yang sudah tersimpan (kosong untuk project baru).
 */
export function stageSyncStatements(
  ctx: ServiceCtx,
  projectId: string,
  tenantId: string,
  existing: ProjectStageView[],
  stageKeys: StageKey[],
): BatchItem<"sqlite">[] {
  const wanted = new Set<StageKey>(stageKeys);
  const stored = new Set<StageKey>(existing.map((row) => row.stage));
  const today = todayJakarta(ctx.now);
  const toAdd = stageKeys.filter((key) => !stored.has(key));
  const toDelete = existing.filter((row) => !wanted.has(row.stage));

  // Tanpa perubahan stage, tidak ada yang dicek. Data stage lama tidak boleh
  // membuat simpan form (yang selalu mengirim `stage_keys`) dibalas 409.
  if (toAdd.length === 0 && toDelete.length === 0) {
    return [];
  }

  const closing = existing.find((row) => isCloseStage(row.stage));
  const blocked = toAdd.find((key) => !isCloseStage(key));
  if (closing && wanted.has(closing.stage) && blocked) {
    const closingLabel = stageOf(closing.stage).label;
    throw new AppError(
      "conflict",
      `Project sudah ditutup dengan ${closingLabel}. Hapus stage penutup dulu sebelum mencatat ${stageOf(blocked).label}.`,
    );
  }

  assertCloseIsLast([
    ...existing.filter((row) => wanted.has(row.stage)),
    ...toAdd.map((stage) => ({ stage, date: today })),
  ]);

  const added = toAdd.map((stage) => ({ id: crypto.randomUUID(), stage }));
  const statements: BatchItem<"sqlite">[] = [];

  for (const chunk of chunkRows(
    toDelete.map((row) => row.id),
    1,
  )) {
    statements.push(
      ctx.db
        .delete(projectStages)
        .where(
          and(
            inArray(projectStages.id, chunk),
            ofTenant(projectStages.tenantId, tenantId),
          ),
        ),
    );
  }
  for (const { id, stage } of added) {
    statements.push(
      ctx.db.insert(projectStages).values({
        id,
        projectId,
        stage,
        date: today,
        createdBy: ctx.actor.personnelId,
        createdAt: ctx.now,
        tenantId,
      }),
    );
  }
  statements.push(projectCacheStatement(ctx, projectId, tenantId));
  for (const { id, stage } of added) {
    statements.push(
      auditStatement(ctx, tenantId, AUDIT_ENTITY, id, "create", {
        project_id: projectId,
        stage,
        date: today,
      }),
    );
  }
  for (const row of toDelete) {
    statements.push(
      auditStatement(ctx, tenantId, AUDIT_ENTITY, row.id, "delete", {
        snapshot: {
          project_id: projectId,
          stage: row.stage,
          date: row.date,
        },
      }),
    );
  }
  return statements;
}

/**
 * Pelanggaran indeks unik saat menulis batch project (stage atau produk dari
 * dua permintaan bersamaan) dipetakan ke 409. Error lain dikembalikan apa adanya.
 */
export function toStageConflict(error: unknown): unknown {
  if (isUniqueConstraintError(error)) {
    return new AppError(
      "conflict",
      "Project baru saja diubah di tempat lain. Muat ulang lalu coba lagi.",
    );
  }
  return error;
}
