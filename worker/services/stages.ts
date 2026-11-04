// Service stage project (funnel).
//
// Aturan:
// - Izin lewat `canEditProject` (pemilik, manager, admin). Project terhapus 404.
// - Tanggal stage tidak boleh di masa depan (Asia/Jakarta, `ctx.now`).
// - Satu event per stage per project. Close Won dan Close Lost saling eksklusif.
//   Setelah project ditutup, stage non-final ditolak sampai event penutupnya dihapus.
// - Cache `current_stage`, `is_closed`, dan `updated_at` di project ditulis di
//   `db.batch()` yang sama dengan stage dan audit. Nilainya dihitung ulang
//   dengan `deriveStageState` dari daftar stage sesudah perubahan.
import { eq } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import { todayJakarta } from "../../shared/dates";
import type {
  StageCreateInput,
  StageDateUpdateInput,
} from "../../shared/schemas/stage";
import {
  deriveStageState,
  isCloseStage,
  type StageEvent,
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

function toEvents(stages: ProjectStageView[]): StageEvent[] {
  return stages.map((row) => ({ stage: row.stage, date: row.date }));
}

function findStage(stages: ProjectStageView[], stageId: string) {
  const target = stages.find((row) => row.id === stageId);
  if (!target) {
    throw new AppError("not_found", "Stage tidak ditemukan.");
  }
  return target;
}

/** Cache project mengikuti daftar stage sesudah perubahan. */
function projectCacheStatement(
  ctx: ServiceCtx,
  projectId: string,
  events: StageEvent[],
) {
  const state = deriveStageState(events);
  return ctx.db
    .update(projects)
    .set({
      currentStage: state.current_stage,
      isClosed: state.is_closed,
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

  const id = crypto.randomUUID();
  const nextEvents: StageEvent[] = [
    ...toEvents(existing),
    { stage: input.stage, date },
  ];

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
      projectCacheStatement(ctx, projectId, nextEvents),
      auditStatement(ctx, AUDIT_ENTITY, id, "create", {
        project_id: projectId,
        stage: input.stage,
        date,
      }),
    ]);
  } catch (error) {
    // Pelanggaran unik dari DB (dua permintaan bersamaan) dipetakan ke 409.
    if (isUniqueConstraintError(error)) {
      throw new AppError(
        "conflict",
        `Stage ${label} sudah tercatat. Ubah tanggal stage yang sudah ada.`,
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

  const nextEvents = existing.map((row) => ({
    stage: row.stage,
    date: row.id === stageId ? input.date : row.date,
  }));
  const statements: Statements = [
    ctx.db
      .update(projectStages)
      .set({ date: input.date })
      .where(eq(projectStages.id, stageId)),
    projectCacheStatement(ctx, projectId, nextEvents),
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
  const nextEvents = toEvents(existing.filter((row) => row.id !== stageId));

  const statements: Statements = [
    ctx.db.delete(projectStages).where(eq(projectStages.id, stageId)),
    projectCacheStatement(ctx, projectId, nextEvents),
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
