// Service aktivitas dan evidence manual.
//
// Aturan:
// - Aktivitas adalah catatan kerja TPS di luar Funnel (extra miles, out of
//   scope, dan lainnya). Tidak terhubung ke project dan tidak memengaruhi
//   Last Update atau First Activity project.
// - Staff mencatat aktivitas atas namanya sendiri. Manager dan admin wajib
//   memilih personnel aktif.
// - Tipe aktivitas harus ada di `activity_types` (bisa ditambah lewat
//   find-or-create di `activity-types.ts`).
// - Ubah dan hapus lewat `canEditActivity`.
// - Tanggal aktivitas tidak boleh di masa depan (Asia/Jakarta, `ctx.now`).
// - Aktivitas, evidence, dan audit ditulis dalam satu `db.batch()`.
import { and, asc, desc, eq, gte, inArray, lte } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import { todayJakarta } from "../../shared/dates";
import {
  ACTIVITY_LIST_LIMIT,
  type ActivityCreateInput,
  type ActivityListQuery,
  type ActivityUpdateInput,
} from "../../shared/schemas/activity";
import { FIRST_TENANT_ID } from "../../shared/tenant";
import type { ActivityView, EvidenceView } from "../../shared/types";
import { chunkRows } from "../db/bulk";
import { type Db, schema } from "../db/client";
import { AppError } from "../errors";
import { canEditActivity, canManageTenantRecords } from "../policy";
import { assertActivityTypeExists } from "./activity-types";
import { auditStatement } from "./audit";
import type { ServiceCtx } from "./context";
import { roleIn } from "./tenant-scope";

const { activities, activityTypes, evidence, personnel } = schema;

type Statements = [BatchItem<"sqlite">, ...BatchItem<"sqlite">[]];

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

/** Satu baris aktivitas beserta join personnel dan nama tipe. */
function selectActivities(db: Db) {
  return db
    .select({
      activity: activities,
      personnelFullName: personnel.fullName,
      personnelShortName: personnel.shortName,
      typeName: activityTypes.name,
    })
    .from(activities)
    .innerJoin(personnel, eq(personnel.id, activities.personnelId))
    .leftJoin(activityTypes, eq(activityTypes.id, activities.typeId));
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
    ({ activity, personnelFullName, personnelShortName, typeName }) => ({
      id: activity.id,
      personnel: {
        id: activity.personnelId,
        full_name: personnelFullName,
        short_name: personnelShortName,
      },
      // Tipe selalu ada (dicek saat tulis). Fallback id hanya untuk data rusak.
      type: { id: activity.typeId, name: typeName ?? activity.typeId },
      date: activity.date,
      summary: activity.summary,
      source: activity.source,
      evidence: evidenceMap.get(activity.id) ?? [],
      can_edit: canEditActivity(
        ctx.actor,
        roleIn(ctx, activity.tenantId),
        activity,
      ),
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

/** Daftar aktivitas, terbaru di atas, dengan filter TPS, tipe, dan tanggal. */
export async function listActivities(
  ctx: ServiceCtx,
  query: ActivityListQuery,
): Promise<ActivityView[]> {
  if (query.from && query.to && query.from > query.to) {
    throw invalid("to", "Tanggal akhir harus sama atau sesudah tanggal awal.");
  }
  const where = and(
    query.tps ? eq(activities.personnelId, query.tps) : undefined,
    query.type ? eq(activities.typeId, query.type) : undefined,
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
  // Sementara (multi-tenant task 5.1): Tenant aktivitas baru selalu TPS 1,
  // diganti `resolveWriteTenant` di task 8.
  let personnelId = ctx.actor.personnelId;
  if (canManageTenantRecords(ctx.actor, roleIn(ctx, FIRST_TENANT_ID))) {
    if (!input.personnel_id) {
      throw invalid("personnel_id", "Personnel wajib dipilih.");
    }
    await assertActivePersonnel(ctx.db, input.personnel_id);
    personnelId = input.personnel_id;
  }

  await assertActivityTypeExists(ctx.db, input.type_id);
  assertNotFuture(input.date, ctx.now);

  const id = crypto.randomUUID();
  const links = input.evidence_links ?? [];
  const statements: Statements = [
    ctx.db.insert(activities).values({
      id,
      personnelId,
      typeId: input.type_id,
      date: input.date,
      summary: input.summary,
      source: ctx.source,
      createdBy: ctx.actor.personnelId,
      createdAt: ctx.now,
      updatedAt: ctx.now,
      // Sementara (multi-tenant task 2.4), diganti resolveWriteTenant di task 8.
      tenantId: FIRST_TENANT_ID,
    }),
    ...links.map((url) =>
      ctx.db.insert(evidence).values({
        id: crypto.randomUUID(),
        activityId: id,
        kind: "link",
        url,
        createdBy: ctx.actor.personnelId,
        createdAt: ctx.now,
        tenantId: FIRST_TENANT_ID,
      }),
    ),
    auditStatement(ctx, FIRST_TENANT_ID, AUDIT_ENTITY, id, "create", {
      after: {
        personnel_id: personnelId,
        type_id: input.type_id,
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
  if (!canEditActivity(ctx.actor, roleIn(ctx, current.tenantId), current)) {
    throw new AppError(
      "forbidden",
      "Anda hanya dapat mengubah aktivitas milik sendiri.",
    );
  }

  const next: Partial<typeof activities.$inferInsert> = {};
  const before: Record<string, unknown> = {};
  const after: Record<string, unknown> = {};

  if (patch.type_id !== undefined && patch.type_id !== current.typeId) {
    await assertActivityTypeExists(ctx.db, patch.type_id);
    next.typeId = patch.type_id;
    before.type_id = current.typeId;
    after.type_id = patch.type_id;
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
    auditStatement(ctx, current.tenantId, AUDIT_ENTITY, id, "update", {
      before,
      after,
    }),
  ];
  await ctx.db.batch(statements);
  return getActivityView(ctx, id);
}

/** Hapus permanen aktivitas dan evidence-nya. Snapshot dicatat di audit. */
export async function deleteActivity(
  ctx: ServiceCtx,
  id: string,
): Promise<{ id: string }> {
  const current = await loadActivity(ctx.db, id);
  if (!canEditActivity(ctx.actor, roleIn(ctx, current.tenantId), current)) {
    throw new AppError(
      "forbidden",
      "Anda hanya dapat menghapus aktivitas milik sendiri.",
    );
  }
  const snapshot = await getActivityView(ctx, id);
  await ctx.db.batch([
    ctx.db.delete(evidence).where(eq(evidence.activityId, id)),
    ctx.db.delete(activities).where(eq(activities.id, id)),
    auditStatement(ctx, current.tenantId, AUDIT_ENTITY, id, "delete", {
      snapshot,
    }),
  ]);
  return { id };
}
