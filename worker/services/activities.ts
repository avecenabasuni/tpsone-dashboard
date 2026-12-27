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
import { and, asc, desc, eq, gte, inArray, lte, sql } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import { todayJakarta } from "../../shared/dates";
import {
  ACTIVITY_LIST_LIMIT,
  type ActivityCreateInput,
  type ActivityListQuery,
  type ActivityUpdateInput,
} from "../../shared/schemas/activity";
import type { ActivityView, EvidenceView } from "../../shared/types";
import { chunkRows } from "../db/bulk";
import { type Db, schema } from "../db/client";
import { AppError } from "../errors";
import {
  canAssignOwner,
  canCreateInTenant,
  canEditActivity,
  canManageOthers,
} from "../policy";
import { assertActivityTypeExists } from "./activity-types";
import { auditStatement } from "./audit";
import type { ServiceCtx } from "./context";
import {
  assertActiveMember,
  inReach,
  inSelectedTenants,
  type NoTenantUpdate,
  ofTenant,
  resolveWriteTenant,
  roleIn,
} from "./tenant-scope";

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
  ctx: ServiceCtx,
  activityIds: string[],
): Promise<Map<string, EvidenceView[]>> {
  const grouped = new Map<string, EvidenceView[]>();
  for (const chunk of chunkRows(activityIds, 1)) {
    const rows = await ctx.db
      .select()
      .from(evidence)
      .where(
        and(
          inArray(evidence.activityId, chunk),
          inSelectedTenants(ctx, evidence.tenantId),
        ),
      )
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
    ctx,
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
      tenant: {
        id: activity.tenantId,
        name:
          ctx.tenants.access.find((t) => t.id === activity.tenantId)?.name ??
          "",
      },
      date: activity.date,
      summary: activity.summary,
      source: activity.source,
      evidence: evidenceMap.get(activity.id) ?? [],
      can_edit: canEditActivity(
        ctx.actor,
        roleIn(ctx, activity.tenantId),
        ctx.org,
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
    .where(
      and(
        eq(activities.id, id),
        inSelectedTenants(ctx, activities.tenantId),
        inReach(ctx, activities.personnelId),
      ),
    )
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

/**
 * Aktivitas mentah untuk pengecekan izin dan diff audit. Aktivitas di luar
 * Pilihan_Tenant dibalas 404 (Req 3.3).
 */
async function loadActivity(ctx: ServiceCtx, id: string) {
  const row = await ctx.db.query.activities.findFirst({
    where: and(
      eq(activities.id, id),
      inSelectedTenants(ctx, activities.tenantId),
      inReach(ctx, activities.personnelId),
    ),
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
    inSelectedTenants(ctx, activities.tenantId),
    inReach(ctx, activities.personnelId),
    query.q
      ? sql`instr(lower(${activities.summary} || ' ' || coalesce(${activityTypes.name}, ${activities.typeId}) || ' ' || ${personnel.fullName} || ' ' || ${personnel.shortName}), lower(${query.q})) > 0`
      : undefined,
    query.tps ? eq(activities.personnelId, query.tps) : undefined,
    query.type ? eq(activities.typeId, query.type) : undefined,
    query.from ? gte(activities.date, query.from) : undefined,
    query.to ? lte(activities.date, query.to) : undefined,
  );
  const rows = await selectActivities(ctx.db)
    .where(where)
    .orderBy(desc(activities.date), desc(activities.createdAt))
    .limit(query.limit ?? ACTIVITY_LIST_LIMIT);
  return toViews(ctx, rows);
}

/** Mencatat aktivitas beserta link bukti manual, dalam satu batch. */
export async function createActivity(
  ctx: ServiceCtx,
  input: ActivityCreateInput,
): Promise<ActivityView> {
  const tenantId = resolveWriteTenant(ctx, input.tenant_id);
  const role = roleIn(ctx, tenantId);
  if (!canCreateInTenant(ctx.actor, role)) {
    throw new AppError(
      "forbidden",
      "Anda tidak dapat menambah aktivitas di tim ini.",
    );
  }

  // Tanpa bawahan: personnel selalu dirinya, apa pun nilai yang dikirim client.
  let personnelId = ctx.actor.personnelId;
  if (canManageOthers(ctx.actor, ctx.org)) {
    if (!input.personnel_id) {
      throw invalid("personnel_id", "Personnel wajib dipilih.");
    }
    if (!canAssignOwner(ctx.actor, role, ctx.org, input.personnel_id)) {
      throw invalid(
        "personnel_id",
        "Personnel harus Anda sendiri atau bawahan Anda.",
      );
    }
    personnelId = input.personnel_id;
  }
  await assertActiveMember(ctx, tenantId, personnelId, {
    field: "personnel_id",
    staffOnly: false,
  });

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
      tenantId,
    }),
    ...links.map((url) =>
      ctx.db.insert(evidence).values({
        id: crypto.randomUUID(),
        activityId: id,
        kind: "link",
        url,
        createdBy: ctx.actor.personnelId,
        createdAt: ctx.now,
        tenantId,
      }),
    ),
    auditStatement(ctx, tenantId, AUDIT_ENTITY, id, "create", {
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
  const current = await loadActivity(ctx, id);
  if (
    !canEditActivity(ctx.actor, roleIn(ctx, current.tenantId), ctx.org, current)
  ) {
    throw new AppError(
      "forbidden",
      "Anda hanya dapat mengubah aktivitas milik sendiri.",
    );
  }

  // Tenant aktivitas tidak pernah berubah setelah insert (Req 7.7).
  const next: NoTenantUpdate<Partial<typeof activities.$inferInsert>> = {};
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
      .where(
        and(
          eq(activities.id, id),
          ofTenant(activities.tenantId, current.tenantId),
        ),
      ),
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
  const current = await loadActivity(ctx, id);
  if (
    !canEditActivity(ctx.actor, roleIn(ctx, current.tenantId), ctx.org, current)
  ) {
    throw new AppError(
      "forbidden",
      "Anda hanya dapat menghapus aktivitas milik sendiri.",
    );
  }
  const snapshot = await getActivityView(ctx, id);
  await ctx.db.batch([
    ctx.db
      .delete(evidence)
      .where(
        and(
          eq(evidence.activityId, id),
          ofTenant(evidence.tenantId, current.tenantId),
        ),
      ),
    ctx.db
      .delete(activities)
      .where(
        and(
          eq(activities.id, id),
          ofTenant(activities.tenantId, current.tenantId),
        ),
      ),
    auditStatement(ctx, current.tenantId, AUDIT_ENTITY, id, "delete", {
      snapshot,
    }),
  ]);
  return { id };
}
