// Service stage project (funnel).
//
// Aturan:
// - Izin lewat `canEditProject` (pemilik, manager, admin). Project terhapus 404.
// - Tanggal stage tidak boleh di masa depan (Asia/Jakarta, `ctx.now`).
// - Satu event per stage per project. Close Won dan Close Lost saling eksklusif.
//   Setelah project ditutup, stage non-final ditolak sampai event penutupnya dihapus.
// - Tanggal stage penutup tidak boleh lebih awal dari stage lain (409).
// - Cache `current_stage`, `is_closed`, dan `updated_at` di project ditulis di
//   `db.batch()` yang sama dengan stage dan audit. Nilainya dihitung di SQL
//   dari baris `project_stages` di dalam batch itu (lihat
//   `projectCacheStatement`), bukan dari daftar yang dibaca sebelum batch.
//   Dengan begitu dua request bersamaan tetap menghasilkan cache yang benar.
// - Cek aturan di service tetap berbasis query lalu tulis. Indeks unik
//   (project_id, stage) dan indeks unik parsial stage penutup menjadi pengaman
//   terakhir di database, dan pelanggarannya dipetakan ke 409.
import { eq, sql } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import { todayJakarta } from "../../shared/dates";
import type {
  StageCreateInput,
  StageDateUpdateInput,
} from "../../shared/schemas/stage";
import {
  isCloseStage,
  STAGE_KEYS,
  STAGES,
  type StageKey,
  stageOf,
} from "../../shared/stages";
import type { ProjectDetailView, ProjectStageView } from "../../shared/types";
import { schema } from "../db/client";
import { isUniqueConstraintError } from "../db/errors";
import { AppError } from "../errors";
import { canEditProject } from "../policy";
import { auditStatement } from "./audit";
import type { ServiceCtx } from "./context";
import { getProject, loadActiveProject, loadProjectStages } from "./projects";

const { projects, projectStages } = schema;

type Statements = [BatchItem<"sqlite">, ...BatchItem<"sqlite">[]];

const AUDIT_ENTITY = "project_stage";

function dateError(message: string): AppError {
  return new AppError("validation", "Input tidak valid", { date: message });
}

function assertNotFuture(date: string, now: number): void {
  if (date > todayJakarta(now)) {
    throw dateError("Tanggal tidak boleh di masa depan.");
  }
}

/** Project yang boleh diubah stage-nya oleh actor. */
async function loadEditableProject(ctx: ServiceCtx, projectId: string) {
  const project = await loadActiveProject(ctx.db, projectId);
  if (!canEditProject(ctx.actor, project)) {
    throw new AppError(
      "forbidden",
      "Anda hanya dapat mengubah stage project milik sendiri.",
    );
  }
  return project;
}

/**
 * Stage penutup harus menjadi event terakhir: tanggalnya tidak boleh lebih
 * awal dari stage lain. `events` adalah daftar stage sesudah perubahan.
 * Tanggal yang sama boleh, karena stage penutup menang lewat `order`.
 */
function assertCloseIsLast(events: { stage: StageKey; date: string }[]): void {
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

function findStage(stages: ProjectStageView[], stageId: string) {
  const target = stages.find((row) => row.id === stageId);
  if (!target) {
    throw new AppError("not_found", "Stage tidak ditemukan.");
  }
  return target;
}

/** `order` stage sebagai ekspresi SQL, untuk memilih stage pada tanggal yang sama. */
const stageOrderSql = sql`CASE ps.stage ${sql.join(
  STAGES.map((stage) => sql`WHEN ${stage.key} THEN ${stage.order}`),
  sql` `,
)} END`;

const closeStageKeysSql = sql.join(
  STAGE_KEYS.filter(isCloseStage).map((key) => sql`${key}`),
  sql`, `,
);

/**
 * Cache project dihitung dari baris `project_stages` saat statement ini
 * dijalankan di dalam batch, dengan aturan yang sama seperti
 * `deriveStageState` (tanggal terbaru, lalu `order` tertinggi; closed jika ada
 * stage penutup). Test `expectCacheConsistent` memastikan keduanya sama.
 */
function projectCacheStatement(ctx: ServiceCtx, projectId: string) {
  return ctx.db
    .update(projects)
    .set({
      currentStage: sql`(SELECT ps.stage FROM project_stages ps WHERE ps.project_id = ${projectId} ORDER BY ps.date DESC, ${stageOrderSql} DESC LIMIT 1)`,
      isClosed: sql`EXISTS (SELECT 1 FROM project_stages ps WHERE ps.project_id = ${projectId} AND ps.stage IN (${closeStageKeysSql}))`,
      updatedAt: ctx.now,
    })
    .where(eq(projects.id, projectId));
}

/** Menambah stage. Tanggal kosong berarti hari ini (Asia/Jakarta). */
export async function addStage(
  ctx: ServiceCtx,
  projectId: string,
  input: StageCreateInput,
): Promise<ProjectDetailView> {
  await loadEditableProject(ctx, projectId);

  const date = input.date ?? todayJakarta(ctx.now);
  assertNotFuture(date, ctx.now);

  const existing = await loadProjectStages(ctx.db, projectId);
  const label = stageOf(input.stage).label;

  const sameStage = existing.find((row) => row.stage === input.stage);
  if (sameStage) {
    throw new AppError(
      "conflict",
      `Stage ${label} sudah tercatat pada ${sameStage.date}. Ubah tanggal stage yang sudah ada.`,
    );
  }

  const closing = existing.find((row) => isCloseStage(row.stage));
  if (closing) {
    const closingLabel = stageOf(closing.stage).label;
    throw new AppError(
      "conflict",
      isCloseStage(input.stage)
        ? `Project sudah memiliki ${closingLabel}. Hapus stage itu dulu sebelum mencatat ${label}.`
        : `Project sudah ditutup dengan ${closingLabel}. Hapus stage penutup dulu sebelum mencatat ${label}.`,
    );
  }

  assertCloseIsLast([...existing, { stage: input.stage, date }]);

  const id = crypto.randomUUID();

  try {
    await ctx.db.batch([
      ctx.db.insert(projectStages).values({
        id,
        projectId,
        stage: input.stage,
        date,
        createdBy: ctx.actor.personnelId,
        createdAt: ctx.now,
      }),
      projectCacheStatement(ctx, projectId),
      auditStatement(ctx, AUDIT_ENTITY, id, "create", {
        project_id: projectId,
        stage: input.stage,
        date,
      }),
    ]);
  } catch (error) {
    // Pelanggaran unik dari DB (dua permintaan bersamaan) dipetakan ke 409.
    // Untuk stage penutup, yang bentrok bisa juga Close Won lawan Close Lost.
    if (isUniqueConstraintError(error)) {
      throw new AppError(
        "conflict",
        isCloseStage(input.stage)
          ? `Project sudah memiliki stage penutup. Muat ulang detail project sebelum mencatat ${label}.`
          : `Stage ${label} sudah tercatat. Ubah tanggal stage yang sudah ada.`,
      );
    }
    throw error;
  }
  return getProject(ctx, projectId);
}

/** Mengubah tanggal stage. Stage dan jenisnya tidak bisa diubah. */
export async function updateStageDate(
  ctx: ServiceCtx,
  projectId: string,
  stageId: string,
  input: StageDateUpdateInput,
): Promise<ProjectDetailView> {
  await loadEditableProject(ctx, projectId);

  const existing = await loadProjectStages(ctx.db, projectId);
  const target = findStage(existing, stageId);
  assertNotFuture(input.date, ctx.now);

  if (input.date === target.date) {
    return getProject(ctx, projectId);
  }

  assertCloseIsLast(
    existing.map((row) =>
      row.id === stageId ? { stage: row.stage, date: input.date } : row,
    ),
  );

  const statements: Statements = [
    ctx.db
      .update(projectStages)
      .set({ date: input.date })
      .where(eq(projectStages.id, stageId)),
    projectCacheStatement(ctx, projectId),
    auditStatement(ctx, AUDIT_ENTITY, stageId, "update", {
      before: { date: target.date },
      after: { date: input.date },
    }),
  ];
  await ctx.db.batch(statements);
  return getProject(ctx, projectId);
}

/**
 * Menghapus stage (hard delete, snapshot di audit). Menghapus Close Won atau
 * Close Lost membuka kembali project.
 */
export async function deleteStage(
  ctx: ServiceCtx,
  projectId: string,
  stageId: string,
): Promise<ProjectDetailView> {
  await loadEditableProject(ctx, projectId);

  const existing = await loadProjectStages(ctx.db, projectId);
  const target = findStage(existing, stageId);

  const statements: Statements = [
    ctx.db.delete(projectStages).where(eq(projectStages.id, stageId)),
    projectCacheStatement(ctx, projectId),
    auditStatement(ctx, AUDIT_ENTITY, stageId, "delete", {
      snapshot: {
        project_id: projectId,
        stage: target.stage,
        date: target.date,
      },
    }),
  ];
  await ctx.db.batch(statements);
  return getProject(ctx, projectId);
}
