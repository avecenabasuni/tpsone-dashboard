// Service aktivitas dan evidence manual.
//
// Aturan:
// - Staff mencatat aktivitas atas namanya sendiri. Manager dan admin wajib
//   memilih personnel aktif.
// - Project boleh kosong. Jika dipilih, staff hanya boleh memakai project miliknya
//   (`canEditProject`), sedangkan manager dan admin boleh memakai project siapa pun.
// - Ubah dan hapus lewat `canEditActivity`.
// - Tanggal aktivitas tidak boleh di masa depan (Asia/Jakarta, `ctx.now`).
// - Aktivitas, evidence, dan audit ditulis dalam satu `db.batch()`.
// - Nilai Last Update dan First Activity project dihitung dari tabel ini di
//   `projects.ts` (Task 6.3), bukan disimpan di sini.
import { and, asc, desc, eq, gte, inArray, isNull, lte } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import { todayJakarta } from "../../shared/dates";
import type {
  ActivityCreateInput,
  ActivityListQuery,
  ActivityUpdateInput,
} from "../../shared/schemas/activity";
import type { ActivityView, EvidenceView } from "../../shared/types";
import { chunkRows } from "../db/bulk";
import { type Db, schema } from "../db/client";
import { AppError } from "../errors";
import {
  canEditActivity,
  canEditProject,
  canManageAllRecords,
} from "../policy";
import { auditStatement } from "./audit";
import type { ServiceCtx } from "./context";

const { activities, customers, evidence, personnel, projects } = schema;

type Statements = [BatchItem<"sqlite">, ...BatchItem<"sqlite">[]];

/** Batas baris daftar aktivitas dalam satu respons. */
export const ACTIVITY_LIST_LIMIT = 200;

const AUDIT_ENTITY = "activity";

function invalid(field: string, message: string): AppError {
  return new AppError("validation", "Input tidak valid", { [field]: message });
}

function assertNotFuture(date: string, now: number): void {
  if (date > todayJakarta(now)) {
    throw invalid("date", "Tanggal tidak boleh di masa depan.");
  }
}

async function assertActivePersonnel(db: Db, personnelId: string) {
  const row = await db.query.personnel.findFirst({
    where: eq(personnel.id, personnelId),
  });
  if (!row?.active) {
    throw invalid("personnel_id", "Personnel tidak ditemukan atau nonaktif.");
  }
}

/** Project yang dipilih harus ada dan boleh dipakai actor. */
async function assertProjectAllowed(ctx: ServiceCtx, projectId: string) {
  const project = await ctx.db.query.projects.findFirst({
    where: and(eq(projects.id, projectId), isNull(projects.deletedAt)),
  });
  if (!project) {
    throw invalid("project_id", "Project tidak ditemukan.");
  }
  if (!canEditProject(ctx.actor, project)) {
    throw new AppError(
      "forbidden",
      "Anda hanya dapat mencatat aktivitas pada project milik sendiri.",
    );
  }
}

/** Satu baris aktivitas beserta join personnel dan customer project. */
function selectActivities(db: Db) {
  return db
    .select({
      activity: activities,
      personnelFullName: personnel.fullName,
      personnelShortName: personnel.shortName,
      customerName: customers.name,
    })
    .from(activities)
    .innerJoin(personnel, eq(personnel.id, activities.personnelId))
    .leftJoin(projects, eq(projects.id, activities.projectId))
    .leftJoin(customers, eq(customers.id, projects.customerId));
}

type ActivityRow = Awaited<ReturnType<typeof selectActivities>>[number];

/** Evidence untuk sekumpulan aktivitas. Dipecah supaya di bawah 100 parameter. */
async function loadEvidence(
  db: Db,
  activityIds: string[],
): Promise<Map<string, EvidenceView[]>> {
  const grouped = new Map<string, EvidenceView[]>();
  for (const chunk of chunkRows(activityIds, 1)) {
    const rows = await db
      .select()
      .from(evidence)
      .where(inArray(evidence.activityId, chunk))
      .orderBy(asc(evidence.createdAt));
    for (const row of rows) {
      if (!row.activityId) {
        continue;
      }
      const view: EvidenceView = {
        id: row.id,
        kind: row.kind,
        url: row.url,
        subject: row.subject,
        from_addr: row.fromAddr,
        occurred_at: row.occurredAt,
        snippet: row.snippet,
      };
      const bucket = grouped.get(row.activityId);
      if (bucket) {
        bucket.push(view);
      } else {
        grouped.set(row.activityId, [view]);
      }
    }
  }
  return grouped;
}

async function toViews(
  ctx: ServiceCtx,
  rows: ActivityRow[],
): Promise<ActivityView[]> {
  const evidenceMap = await loadEvidence(
    ctx.db,
    rows.map((row) => row.activity.id),
  );
  return rows.map(
    ({ activity, personnelFullName, personnelShortName, customerName }) => ({
      id: activity.id,
      personnel: {
        id: activity.personnelId,
        full_name: personnelFullName,
        short_name: personnelShortName,
      },
      project:
        activity.projectId && customerName !== null
          ? { id: activity.projectId, customer_name: customerName }
          : null,
      type: activity.type,
      date: activity.date,
      summary: activity.summary,
      source: activity.source,
      evidence: evidenceMap.get(activity.id) ?? [],
      can_edit: canEditActivity(ctx.actor, activity),
      created_at: activity.createdAt,
      updated_at: activity.updatedAt,
    }),
  );
}

async function getActivityView(
  ctx: ServiceCtx,
  id: string,
): Promise<ActivityView> {
  const [row] = await selectActivities(ctx.db)
    .where(eq(activities.id, id))
    .limit(1);
  if (!row) {
    throw new AppError("not_found", "Aktivitas tidak ditemukan.");
  }
  const [view] = await toViews(ctx, [row]);
  if (!view) {
    throw new AppError("not_found", "Aktivitas tidak ditemukan.");
  }
  return view;
}

/** Aktivitas mentah untuk pengecekan izin dan diff audit. */
async function loadActivity(db: Db, id: string) {
  const row = await db.query.activities.findFirst({
    where: eq(activities.id, id),
  });
  if (!row) {
    throw new AppError("not_found", "Aktivitas tidak ditemukan.");
  }
  return row;
}

/** Daftar aktivitas, terbaru di atas, dengan filter TPS, tipe, project, dan tanggal. */
export async function listActivities(
  ctx: ServiceCtx,
  query: ActivityListQuery,
): Promise<ActivityView[]> {
  if (query.from && query.to && query.from > query.to) {
    throw invalid("to", "Tanggal akhir harus sama atau sesudah tanggal awal.");
  }
  const where = and(
    query.tps ? eq(activities.personnelId, query.tps) : undefined,
    query.type ? eq(activities.type, query.type) : undefined,
    query.project ? eq(activities.projectId, query.project) : undefined,
    query.from ? gte(activities.date, query.from) : undefined,
    query.to ? lte(activities.date, query.to) : undefined,
  );
  const rows = await selectActivities(ctx.db)
    .where(where)
    .orderBy(desc(activities.date), desc(activities.createdAt))
    .limit(ACTIVITY_LIST_LIMIT);
  return toViews(ctx, rows);
}

/** Mencatat aktivitas beserta link bukti manual, dalam satu batch. */
export async function createActivity(
  ctx: ServiceCtx,
  input: ActivityCreateInput,
): Promise<ActivityView> {
  // Staff: personnel selalu dirinya, apa pun nilai yang dikirim client.
  let personnelId = ctx.actor.personnelId;
  if (canManageAllRecords(ctx.actor)) {
    if (!input.personnel_id) {
      throw invalid("personnel_id", "Personnel wajib dipilih.");
    }
    await assertActivePersonnel(ctx.db, input.personnel_id);
    personnelId = input.personnel_id;
  }

  const projectId = input.project_id ?? null;
  if (projectId) {
    await assertProjectAllowed(ctx, projectId);
  }
  assertNotFuture(input.date, ctx.now);

  const id = crypto.randomUUID();
  const links = input.evidence_links ?? [];
  const statements: Statements = [
    ctx.db.insert(activities).values({
      id,
      personnelId,
      projectId,
      type: input.type,
      date: input.date,
      summary: input.summary,
      source: ctx.source,
      createdBy: ctx.actor.personnelId,
      createdAt: ctx.now,
      updatedAt: ctx.now,
    }),
    ...links.map((url) =>
      ctx.db.insert(evidence).values({
        id: crypto.randomUUID(),
        activityId: id,
        projectId,
        kind: "link",
        url,
        createdBy: ctx.actor.personnelId,
        createdAt: ctx.now,
      }),
    ),
    auditStatement(ctx, AUDIT_ENTITY, id, "create", {
      after: {
        personnel_id: personnelId,
        project_id: projectId,
        type: input.type,
        date: input.date,
        summary: input.summary,
        evidence_link_count: links.length,
        evidence_links: links,
      },
    }),
  ];
  await ctx.db.batch(statements);
  return getActivityView(ctx, id);
}

/** Mengubah aktivitas. Personnel pencatat tidak bisa dipindah. */
export async function updateActivity(
  ctx: ServiceCtx,
  id: string,
  patch: ActivityUpdateInput,
): Promise<ActivityView> {
  const current = await loadActivity(ctx.db, id);
  if (!canEditActivity(ctx.actor, current)) {
    throw new AppError(
      "forbidden",
      "Anda hanya dapat mengubah aktivitas milik sendiri.",
    );
  }

  const next: Partial<typeof activities.$inferInsert> = {};
  const before: Record<string, unknown> = {};
  const after: Record<string, unknown> = {};

  if (patch.project_id !== undefined) {
    const nextProjectId = patch.project_id ?? null;
    if (nextProjectId !== current.projectId) {
      if (nextProjectId) {
        await assertProjectAllowed(ctx, nextProjectId);
      }
      next.projectId = nextProjectId;
      before.project_id = current.projectId;
      after.project_id = nextProjectId;
    }
  }
  if (patch.type !== undefined && patch.type !== current.type) {
    next.type = patch.type;
    before.type = current.type;
    after.type = patch.type;
  }
  if (patch.date !== undefined && patch.date !== current.date) {
    assertNotFuture(patch.date, ctx.now);
    next.date = patch.date;
    before.date = current.date;
    after.date = patch.date;
  }
  if (patch.summary !== undefined && patch.summary !== current.summary) {
    next.summary = patch.summary;
    before.summary = current.summary;
    after.summary = patch.summary;
  }

  if (Object.keys(next).length === 0) {
    return getActivityView(ctx, id);
  }

  const statements: Statements = [
    ctx.db
      .update(activities)
      .set({ ...next, updatedAt: ctx.now })
      .where(eq(activities.id, id)),
    auditStatement(ctx, AUDIT_ENTITY, id, "update", { before, after }),
  ];
  // Evidence ikut project aktivitas agar tetap konsisten.
  if (next.projectId !== undefined) {
    statements.push(
      ctx.db
        .update(evidence)
        .set({ projectId: next.projectId })
        .where(eq(evidence.activityId, id)),
    );
  }
  await ctx.db.batch(statements);
  return getActivityView(ctx, id);
}

/** Hapus permanen aktivitas dan evidence-nya. Snapshot dicatat di audit. */
export async function deleteActivity(
  ctx: ServiceCtx,
  id: string,
): Promise<{ id: string }> {
  const current = await loadActivity(ctx.db, id);
  if (!canEditActivity(ctx.actor, current)) {
    throw new AppError(
      "forbidden",
      "Anda hanya dapat menghapus aktivitas milik sendiri.",
    );
  }
  const snapshot = await getActivityView(ctx, id);
  await ctx.db.batch([
    ctx.db.delete(evidence).where(eq(evidence.activityId, id)),
    ctx.db.delete(activities).where(eq(activities.id, id)),
    auditStatement(ctx, AUDIT_ENTITY, id, "delete", { snapshot }),
  ]);
  return { id };
}
