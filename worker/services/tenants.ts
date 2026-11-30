// Pengelolaan Tenant (tim) oleh Admin_Global: daftar, buat, ganti nama, dan
// arsip (Req 1 dan 16.1 sampai 16.5). Setiap tulisan dan audit-nya (ber-
// `tenant_id` Tenant itu) berada dalam satu `db.batch()`. Tenant bukan
// Data_Per_Tenant, jadi tidak difilter pilihan Tenant actor.
import { and, asc, eq, ne, type SQL, sql } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import { alias } from "drizzle-orm/sqlite-core";
import type { TenantNameBody } from "../../shared/schemas/tenant";
import type {
  Actor,
  ReactivationPreview,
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

const { personnel, projects, tenants, tenantMembers } = schema;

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

/** Buat Tenant aktif. Nama unik tanpa membedakan huruf besar/kecil (409). */
export async function createTenant(
  ctx: ServiceCtx,
  input: TenantNameBody,
): Promise<TenantView> {
  assertCanManageTenants(ctx.actor);
  const id = `tnt_${crypto.randomUUID()}`;
  await writeTenant(ctx.db, [
    ctx.db.insert(tenants).values({
      id,
      name: input.name,
      status: "active",
      archivedAt: null,
      createdBy: ctx.actor.personnelId,
      createdAt: ctx.now,
      updatedAt: ctx.now,
    }),
    auditStatement(ctx, id, "tenant", id, "create", {
      after: { name: input.name, status: "active" },
    }),
  ]);
  return loadView(ctx.db, id);
}

/** Ganti nama Tenant. Audit mencatat nama lama dan baru. Nama sama persis: tanpa tulisan. */
export async function renameTenant(
  ctx: ServiceCtx,
  id: string,
  input: TenantNameBody,
): Promise<TenantView> {
  assertCanManageTenants(ctx.actor);
  const current = await loadView(ctx.db, id);
  if (current.name === input.name) {
    return current;
  }
  await writeTenant(ctx.db, [
    ctx.db
      .update(tenants)
      .set({ name: input.name, updatedAt: ctx.now })
      .where(eq(tenants.id, id)),
    auditStatement(ctx, id, "tenant", id, "update", {
      before: { name: current.name },
      after: { name: input.name },
    }),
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
      openProjects: sql<number>`(SELECT count(*) FROM ${projects} WHERE ${projects.ownerId} = ${personnel.id} AND ${projects.tenantId} = ${tenants.id} AND ${projects.isClosed} = 0 AND ${projects.deletedAt} IS NULL)`,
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
