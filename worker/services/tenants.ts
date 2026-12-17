// Pengelolaan Tenant (tim) oleh Admin_Global: daftar, buat, ganti nama, dan
// arsip (Req 1 dan 16.1 sampai 16.5). Setiap tulisan dan audit-nya (ber-
// `tenant_id` Tenant itu) berada dalam satu `db.batch()`. Tenant bukan
// Data_Per_Tenant, jadi tidak difilter pilihan Tenant actor.
import { and, asc, count, eq, inArray, ne, type SQL, sql } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import { alias, type SQLiteColumn } from "drizzle-orm/sqlite-core";
import {
  TENANT_CONFIRM_NAME_MESSAGE,
  type TenantBody,
  type TenantDeleteBody,
} from "../../shared/schemas/tenant";
import { TENANT_DELETE_RETENTION_NOTE } from "../../shared/tenant";
import type {
  Actor,
  ReactivationPreview,
  TenantDeletePreview,
  TenantView,
} from "../../shared/types";
import { type Db, schema } from "../db/client";
import { isUniqueConstraintError } from "../db/errors";
import type { Tenant } from "../db/schema";
import { AppError } from "../errors";
import { canManageTenants } from "../policy";
import { auditStatement, guardedAuditStatement } from "./audit";
import type { ServiceCtx } from "./context";
import {
  activeInOtherTenant,
  deactivateMemberStatements,
} from "./tenant-members";
import { ofTenant } from "./tenant-scope";

const {
  activities,
  auditLog,
  certifications,
  evidence,
  personnel,
  personnelProducts,
  personnelTenantSelections,
  products,
  projectAttachments,
  projectComments,
  projectProducts,
  projectStages,
  projects,
  tenants,
  tenantMembers,
} = schema;

const NAME_TAKEN = "Nama tim sudah dipakai.";

function assertCanManageTenants(actor: Actor): void {
  if (!canManageTenants(actor)) {
    throw new AppError("forbidden", "Hanya admin yang dapat mengelola tim.");
  }
}

/** Jumlah keanggotaan aktif di Tenant pada baris `tenants` yang sedang dibaca. */
const activeMemberCount = sql<number>`(SELECT count(*) FROM ${tenantMembers} WHERE ${tenantMembers.tenantId} = ${tenants.id} AND ${tenantMembers.active} = 1)`;

function toView(row: Tenant, activeMembers: number): TenantView {
  return {
    id: row.id,
    name: row.name,
    division: row.division,
    status: row.status,
    archived_at: row.archivedAt,
    active_member_count: activeMembers,
  };
}

async function loadView(db: Db, id: string): Promise<TenantView> {
  const [row] = await db
    .select({ tenant: tenants, members: activeMemberCount })
    .from(tenants)
    .where(eq(tenants.id, id));
  if (!row) {
    throw new AppError("not_found", "Tim tidak ditemukan.");
  }
  return toView(row.tenant, Number(row.members));
}

/** Jalankan penulisan dalam satu batch. Nama yang bentrok dipetakan ke 409. */
async function writeTenant(
  db: Db,
  statements: [BatchItem<"sqlite">, ...BatchItem<"sqlite">[]],
): Promise<void> {
  try {
    await db.batch(statements);
  } catch (error) {
    if (isUniqueConstraintError(error)) {
      throw new AppError("conflict", NAME_TAKEN, { name: NAME_TAKEN });
    }
    throw error;
  }
}

/** Semua Tenant, aktif dan diarsip, urut nama (Req 1.5). */
export async function listTenants(ctx: ServiceCtx): Promise<TenantView[]> {
  assertCanManageTenants(ctx.actor);
  const rows = await ctx.db
    .select({ tenant: tenants, members: activeMemberCount })
    .from(tenants)
    .orderBy(asc(sql`lower(${tenants.name})`), asc(tenants.id));
  return rows.map((row) => toView(row.tenant, Number(row.members)));
}

/** Buat Tenant aktif. Nama unik tanpa membedakan huruf besar/kecil (409). Divisi default TPS. */
export async function createTenant(
  ctx: ServiceCtx,
  input: TenantBody,
): Promise<TenantView> {
  assertCanManageTenants(ctx.actor);
  const id = `tnt_${crypto.randomUUID()}`;
  const division = input.division ?? "tps";
  await writeTenant(ctx.db, [
    ctx.db.insert(tenants).values({
      id,
      name: input.name,
      division,
      status: "active",
      archivedAt: null,
      createdBy: ctx.actor.personnelId,
      createdAt: ctx.now,
      updatedAt: ctx.now,
    }),
    auditStatement(ctx, id, "tenant", id, "create", {
      after: { name: input.name, division, status: "active" },
    }),
  ]);
  return loadView(ctx.db, id);
}

/**
 * Ganti nama dan/atau divisi Tenant. Audit hanya mencatat field yang berubah.
 * Tidak ada yang berubah: tanpa tulisan.
 */
export async function renameTenant(
  ctx: ServiceCtx,
  id: string,
  input: TenantBody,
): Promise<TenantView> {
  assertCanManageTenants(ctx.actor);
  const current = await loadView(ctx.db, id);
  const division = input.division ?? current.division;
  const before: Record<string, string> = {};
  const after: Record<string, string> = {};
  if (current.name !== input.name) {
    before.name = current.name;
    after.name = input.name;
  }
  if (current.division !== division) {
    before.division = current.division;
    after.division = division;
  }
  if (Object.keys(after).length === 0) {
    return current;
  }
  await writeTenant(ctx.db, [
    ctx.db
      .update(tenants)
      .set({ name: input.name, division, updatedAt: ctx.now })
      .where(eq(tenants.id, id)),
    auditStatement(ctx, id, "tenant", id, "update", { before, after }),
  ]);
  return loadView(ctx.db, id);
}

/**
 * Arsip Tenant aktif (Req 16.1). Hanya baris `tenants` yang berubah:
 * keanggotaan, peran Admin_Tenant, penugasan produk, dan data tidak disentuh.
 * Sudah diarsip: kembalikan apa adanya tanpa tulisan. Update dan audit
 * memakai guard status aktif, jadi arsip ganda yang berbalapan hanya menulis
 * sekali.
 */
export async function archiveTenant(
  ctx: ServiceCtx,
  id: string,
): Promise<TenantView> {
  assertCanManageTenants(ctx.actor);
  const current = await loadView(ctx.db, id);
  if (current.status === "archived") {
    return current;
  }
  const isActive = sql`EXISTS (SELECT 1 FROM ${tenants} WHERE ${tenants.id} = ${id} AND ${tenants.status} = 'active')`;
  // Audit lebih dulu: guard-nya membaca status sebelum UPDATE mengubahnya.
  await ctx.db.batch([
    guardedAuditStatement(
      ctx,
      id,
      "tenant",
      id,
      "update",
      {
        before: { status: "active" },
        after: { status: "archived", archived_at: ctx.now },
      },
      isActive,
    ),
    ctx.db
      .update(tenants)
      .set({ status: "archived", archivedAt: ctx.now, updatedAt: ctx.now })
      .where(sql`${tenants.id} = ${id} AND ${tenants.status} = 'active'`),
  ]);
  return loadView(ctx.db, id);
}

type ReactivationRow = ReactivationPreview["deactivations"][number] & {
  wasTenantAdmin: boolean;
};

/**
 * Baca Tenant beserta staff yang akan dinonaktifkan saat Tenant diaktifkan
 * kembali, dalam satu query (Req 16.6, 16.9): keanggotaan aktif di Tenant ini
 * milik personnel ber-role `staff` yang juga Anggota aktif Tenant aktif lain.
 * LEFT JOIN dari `tenants`, supaya Tenant tetap terbaca walaupun daftarnya
 * kosong. Query ini tidak berada di `db.batch()`, jadi nama kolom yang sama di
 * tabel berbeda tidak bertabrakan.
 */
async function readReactivation(
  db: Db,
  id: string,
): Promise<{
  tenant: ReactivationPreview["tenant"];
  rows: ReactivationRow[];
}> {
  const member = alias(tenantMembers, "rm");
  const other = alias(tenantMembers, "om");
  const otherTenant = alias(tenants, "ot");
  const rows = await db
    .select({
      tenantId: tenants.id,
      tenantName: tenants.name,
      status: tenants.status,
      personnelId: personnel.id,
      fullName: personnel.fullName,
      shortName: personnel.shortName,
      wasTenantAdmin: member.isTenantAdmin,
      otherId: otherTenant.id,
      otherName: otherTenant.name,
      openProjects: sql<number>`(SELECT count(*) FROM ${projects} JOIN project_divisions AS od ON od.project_id = ${projects.id} WHERE od.owner_id = ${personnel.id} AND od.tenant_id = ${tenants.id} AND ${projects.isClosed} = 0 AND ${projects.deletedAt} IS NULL)`,
    })
    .from(tenants)
    .leftJoin(
      member,
      and(eq(member.tenantId, tenants.id), eq(member.active, true)),
    )
    .leftJoin(
      personnel,
      and(eq(personnel.id, member.personnelId), eq(personnel.role, "staff")),
    )
    .leftJoin(
      other,
      and(
        eq(other.personnelId, personnel.id),
        eq(other.active, true),
        ne(other.tenantId, tenants.id),
      ),
    )
    .leftJoin(
      otherTenant,
      and(eq(otherTenant.id, other.tenantId), eq(otherTenant.status, "active")),
    )
    .where(eq(tenants.id, id))
    .orderBy(asc(personnel.fullName), asc(otherTenant.name));
  const [first] = rows;
  if (!first) {
    throw new AppError("not_found", "Tim tidak ditemukan.");
  }
  // Satu baris per staff; jika (melanggar aturan) aktif di beberapa Tenant
  // lain, yang dipakai Tenant pertama menurut nama.
  const byPerson = new Map<string, ReactivationRow>();
  for (const row of rows) {
    if (row.personnelId === null || row.otherId === null) continue;
    if (byPerson.has(row.personnelId)) continue;
    byPerson.set(row.personnelId, {
      personnel: {
        id: row.personnelId,
        full_name: row.fullName ?? "",
        short_name: row.shortName ?? "",
      },
      active_in: { id: row.otherId, name: row.otherName ?? "" },
      open_projects: Number(row.openProjects),
      wasTenantAdmin: row.wasTenantAdmin === true,
    });
  }
  return {
    tenant: {
      id: first.tenantId,
      name: first.tenantName,
      status: first.status,
    },
    rows: [...byPerson.values()],
  };
}

/** `GET /tenants/:id/reactivation-preview`: read-only (Req 16.6). */
export async function getReactivationPreview(
  ctx: ServiceCtx,
  id: string,
): Promise<ReactivationPreview> {
  assertCanManageTenants(ctx.actor);
  const { tenant, rows } = await readReactivation(ctx.db, id);
  return {
    tenant,
    deactivations: rows.map(({ wasTenantAdmin: _w, ...item }) => item),
  };
}

/**
 * Aktifkan kembali Tenant diarsip (Req 16.7 sampai 16.10). Tidak pernah
 * ditolak karena keanggotaan atau project open. 1 baca + 1 batch:
 * 1. per staff di pratinjau: audit `tenant_member` dengan
 *    `released_product_ids`, keanggotaan nonaktif tanpa Admin_Tenant, dan
 *    lepas penugasan Tenant ini, semua ber-guard "masih aktif di Tenant aktif
 *    lain" (tanpa cek project open);
 * 2. audit `tenant` (ber-guard status diarsip) dengan jumlah penonaktifan;
 * 3. `status = 'active'`, `archived_at = NULL`.
 * Tenant yang sudah aktif dikembalikan apa adanya tanpa tulisan.
 */
export async function reactivateTenant(
  ctx: ServiceCtx,
  id: string,
): Promise<TenantView> {
  assertCanManageTenants(ctx.actor);
  const { tenant, rows } = await readReactivation(ctx.db, id);
  if (tenant.status === "active") {
    return loadView(ctx.db, id);
  }
  const isArchived = sql`EXISTS (SELECT 1 FROM ${tenants} WHERE ${tenants.id} = ${id} AND ${tenants.status} = 'archived')`;
  // Jumlah statement = 3 × staff + 2. Audit Tenant ditaruh paling depan:
  // guard-nya membaca status diarsip sebelum UPDATE terakhir mengubahnya.
  const memberStatements: BatchItem<"sqlite">[] = rows.flatMap((row) =>
    deactivateMemberStatements(ctx, id, row.personnel.id, {
      wasTenantAdmin: row.wasTenantAdmin,
      guard: andGuards(isArchived, activeInOtherTenant(row.personnel.id, id)),
    }),
  );
  await ctx.db.batch([
    guardedAuditStatement(
      ctx,
      id,
      "tenant",
      id,
      "update",
      {
        before: { status: "archived" },
        after: { status: "active", archived_at: null },
        deactivated_count: rows.length,
        deactivated_personnel_ids: rows.map((row) => row.personnel.id),
      },
      isArchived,
    ),
    ...memberStatements,
    ctx.db
      .update(tenants)
      .set({ status: "active", archivedAt: null, updatedAt: ctx.now })
      .where(and(eq(tenants.id, id), eq(tenants.status, "archived"))),
  ]);
  return loadView(ctx.db, id);
}

function andGuards(a: SQL, b: SQL): SQL {
  return sql`(${a}) AND (${b})`;
}

// ---------------------------------------------------------------------------
// Hapus permanen (Req 17)

const TENANT_NOT_FOUND = "Tim tidak ditemukan.";
const MUST_ARCHIVE = "Tim harus diarsip dulu.";
const CROSS_REF = "Data tim ini masih dirujuk tim lain.";
const DELETE_CHANGED = "Tim berubah saat dihapus. Muat ulang lalu coba lagi.";

/** Tabel ber-`tenant_id` yang ikut terhapus. */
type TenantOwnedTable =
  | typeof evidence
  | typeof activities
  | typeof projectStages
  | typeof projectProducts
  | typeof projects
  | typeof personnelProducts
  | typeof products
  | typeof personnelTenantSelections
  | typeof tenantMembers
  | typeof auditLog;

function countOf(db: Db, table: TenantOwnedTable, tenantId: string) {
  return db
    .select({ value: count() })
    .from(table)
    .where(ofTenant(table.tenantId, tenantId));
}

/** Subquery skalar jumlah baris Tenant itu, dibaca saat statement berjalan. */
function countSql(table: TenantOwnedTable, tenantId: string): SQL {
  return sql`(SELECT count(*) FROM ${table} WHERE ${ofTenant(table.tenantId, tenantId)})`;
}

function ownProducts(db: Db, tenantId: string) {
  return db
    .select({ id: products.id })
    .from(products)
    .where(ofTenant(products.tenantId, tenantId));
}

/** ID semua project Tenant itu (termasuk yang soft delete), untuk tabel anak tanpa tenant_id. */
function projectIdsOf(db: Db, tenantId: string) {
  return db
    .select({ id: projects.id })
    .from(projects)
    .where(ofTenant(projects.tenantId, tenantId));
}

function firstValue(rows: { value: number }[]): number {
  return Number(rows[0]?.value ?? 0);
}

/**
 * `GET /tenants/:id/delete-preview` (Req 17.2): jumlah per tabel dalam satu
 * batch, read-only. `projects` termasuk project soft delete.
 */
export async function getDeletePreview(
  ctx: ServiceCtx,
  id: string,
): Promise<TenantDeletePreview> {
  assertCanManageTenants(ctx.actor);
  const db = ctx.db;
  const [
    tenantRows,
    projectCount,
    activityCount,
    productCount,
    memberCount,
    stageCount,
    evidenceCount,
    assignmentCount,
    auditCount,
    commentCount,
    attachmentCount,
  ] = await db.batch([
    db
      .select({ id: tenants.id, name: tenants.name, status: tenants.status })
      .from(tenants)
      .where(eq(tenants.id, id)),
    countOf(db, projects, id),
    countOf(db, activities, id),
    countOf(db, products, id),
    countOf(db, tenantMembers, id),
    countOf(db, projectStages, id),
    countOf(db, evidence, id),
    countOf(db, personnelProducts, id),
    countOf(db, auditLog, id),
    db
      .select({ value: count() })
      .from(projectComments)
      .where(inArray(projectComments.projectId, projectIdsOf(db, id))),
    db
      .select({ value: count() })
      .from(projectAttachments)
      .where(inArray(projectAttachments.projectId, projectIdsOf(db, id))),
  ]);
  const [tenant] = tenantRows;
  if (!tenant) {
    throw new AppError("not_found", TENANT_NOT_FOUND);
  }
  return {
    tenant: { id: tenant.id, name: tenant.name },
    status: tenant.status,
    counts: {
      projects: firstValue(projectCount),
      activities: firstValue(activityCount),
      products: firstValue(productCount),
      memberships: firstValue(memberCount),
      project_stages: firstValue(stageCount),
      evidence: firstValue(evidenceCount),
      personnel_products: firstValue(assignmentCount),
      audit_log: firstValue(auditCount),
      project_comments: firstValue(commentCount),
      project_attachments: firstValue(attachmentCount),
    },
    retention_note: TENANT_DELETE_RETENTION_NOTE,
  };
}

/**
 * Hapus permanen Tenant diarsip (Req 17.1, 17.3 sampai 17.8). 1 cek + 1 batch:
 * - Tenant aktif 409, `confirm_name` tidak sama persis 400, referensi silang
 *   (produk Tenant ini dirujuk `project_products`/`personnel_products` Tenant
 *   lain) 409 dengan log `tenant_delete_cross_ref`;
 * - batch 13 statement, urutan anak ke induk (design.md "Hapus permanen").
 *   Statement 1 sampai 12 memakai guard G (Tenant masih diarsip dengan nama
 *   itu), statement 13 memakai kondisi yang sama. Ulangan setelah sukses
 *   dibalas 404 karena Tenant sudah tidak ada, tanpa tulisan.
 */
export async function deleteTenant(
  ctx: ServiceCtx,
  id: string,
  input: TenantDeleteBody,
  /** Bucket lampiran: file lampiran project Tenant ini ikut dihapus. */
  attachments?: R2Bucket,
): Promise<{ id: string }> {
  assertCanManageTenants(ctx.actor);
  const db = ctx.db;
  const crossRef = (table: typeof projectProducts | typeof personnelProducts) =>
    db
      .select({ value: count() })
      .from(table)
      .where(
        and(
          ne(table.tenantId, id),
          inArray(table.productId, ownProducts(db, id)),
        ),
      );
  const [tenantRows, crossProjects, crossAssignments] = await db.batch([
    db
      .select({ name: tenants.name, status: tenants.status })
      .from(tenants)
      .where(eq(tenants.id, id)),
    crossRef(projectProducts),
    crossRef(personnelProducts),
  ]);
  const [tenant] = tenantRows;
  if (!tenant) {
    throw new AppError("not_found", TENANT_NOT_FOUND);
  }
  if (tenant.status !== "archived") {
    throw new AppError("conflict", MUST_ARCHIVE);
  }
  const confirm = input.confirm_name;
  if (confirm !== tenant.name) {
    throw new AppError("validation", "Input tidak valid", {
      confirm_name: TENANT_CONFIRM_NAME_MESSAGE,
    });
  }
  const crossCount = firstValue(crossProjects) + firstValue(crossAssignments);
  if (crossCount > 0) {
    // Tanda bug: data Tenant lain menunjuk produk Tenant ini. Log tanpa isi data.
    console.error(
      JSON.stringify({
        tag: "tenant_delete_cross_ref",
        tenant_id: id,
        project_products: firstValue(crossProjects),
        personnel_products: firstValue(crossAssignments),
      }),
    );
    throw new AppError("conflict", CROSS_REF);
  }

  // Guard G: nama dibandingkan sama persis (kolom BINARY).
  const guard = sql`EXISTS (SELECT 1 FROM tenants AS dt WHERE dt.id = ${id} AND dt.status = 'archived' AND dt.name = ${confirm})`;
  const deleteOwned = (table: TenantOwnedTable) =>
    db.delete(table).where(and(ofTenant(table.tenantId, id), guard));
  const certificationsOfTenant = inArray(
    certifications.productId,
    ownProducts(db, id),
  );

  // File lampiran di R2 dihapus setelah baris DB terhapus (lihat di bawah).
  const attachmentKeys = (
    await db
      .select({ key: projectAttachments.storageKey })
      .from(projectAttachments)
      .where(inArray(projectAttachments.projectId, projectIdsOf(db, id)))
  ).map((row) => row.key);
  const ofTenantProjects = (column: SQLiteColumn) =>
    and(inArray(column, projectIdsOf(db, id)), guard);

  const results = await db.batch([
    // 1. Audit tanpa Tenant, jumlah dihitung sebelum delete (Req 17.7).
    guardedAuditStatement(
      ctx,
      null,
      "tenant",
      id,
      "delete",
      { tenant_id: id, name: tenant.name, counts: {} },
      guard,
      {
        "counts.evidence": countSql(evidence, id),
        "counts.activities": countSql(activities, id),
        "counts.project_stages": countSql(projectStages, id),
        "counts.project_products": countSql(projectProducts, id),
        "counts.projects": countSql(projects, id),
        "counts.project_comments": sql`(SELECT count(*) FROM ${projectComments} WHERE ${inArray(projectComments.projectId, projectIdsOf(db, id))})`,
        "counts.project_attachments": sql`(SELECT count(*) FROM ${projectAttachments} WHERE ${inArray(projectAttachments.projectId, projectIdsOf(db, id))})`,
        "counts.personnel_products": countSql(personnelProducts, id),
        "counts.certifications_product_cleared": sql`(SELECT count(*) FROM ${certifications} WHERE ${certificationsOfTenant})`,
        "counts.products": countSql(products, id),
        "counts.personnel_tenant_selections": countSql(
          personnelTenantSelections,
          id,
        ),
        "counts.tenant_members": countSql(tenantMembers, id),
        "counts.audit_log": countSql(auditLog, id),
      },
    ),
    deleteOwned(evidence),
    deleteOwned(activities),
    deleteOwned(projectStages),
    deleteOwned(projectProducts),
    db
      .delete(projectComments)
      .where(ofTenantProjects(projectComments.projectId)),
    db
      .delete(projectAttachments)
      .where(ofTenantProjects(projectAttachments.projectId)),
    deleteOwned(projects),
    deleteOwned(personnelProducts),
    // 8. Sertifikasi tetap ada, produknya dikosongkan (Req 17.5).
    db
      .update(certifications)
      .set({ productId: null, updatedAt: ctx.now })
      .where(and(certificationsOfTenant, guard)),
    deleteOwned(products),
    deleteOwned(personnelTenantSelections),
    deleteOwned(tenantMembers),
    deleteOwned(auditLog),
    // 13. Baris Tenant paling akhir, kondisi sama dengan guard G.
    db
      .delete(tenants)
      .where(
        and(
          eq(tenants.id, id),
          eq(tenants.status, "archived"),
          eq(tenants.name, confirm),
        ),
      )
      .returning({ id: tenants.id }),
  ]);
  const deleted = results.at(-1) as { id: string }[];
  if (deleted.length === 0) {
    // Guard gagal karena balapan (diaktifkan kembali, di-rename, atau sudah
    // terhapus request lain): pesan sama dengan pengecekan awal.
    const [now] = await db
      .select({ name: tenants.name, status: tenants.status })
      .from(tenants)
      .where(eq(tenants.id, id));
    if (!now) throw new AppError("not_found", TENANT_NOT_FOUND);
    if (now.status !== "archived") throw new AppError("conflict", MUST_ARCHIVE);
    if (now.name !== confirm) {
      throw new AppError("validation", "Input tidak valid", {
        confirm_name: TENANT_CONFIRM_NAME_MESSAGE,
      });
    }
    throw new AppError("conflict", DELETE_CHANGED);
  }
  await deleteAttachmentObjects(attachments, attachmentKeys, id);
  return { id };
}

/** Hapus file lampiran setelah barisnya terhapus. Gagal hanya dicatat. */
async function deleteAttachmentObjects(
  bucket: R2Bucket | undefined,
  keys: string[],
  tenantId: string,
): Promise<void> {
  if (!bucket || keys.length === 0) return;
  const R2_DELETE_MAX = 1000;
  for (let i = 0; i < keys.length; i += R2_DELETE_MAX) {
    try {
      await bucket.delete(keys.slice(i, i + R2_DELETE_MAX));
    } catch {
      console.log(
        JSON.stringify({
          level: "warn",
          event: "tenant_delete_attachment_objects_failed",
          tenant_id: tenantId,
          count: Math.min(R2_DELETE_MAX, keys.length - i),
        }),
      );
    }
  }
}
