// Pengelolaan Tenant (tim) oleh Admin_Global: daftar, buat, ganti nama, dan
// arsip (Req 1 dan 16.1 sampai 16.5). Setiap tulisan dan audit-nya (ber-
// `tenant_id` Tenant itu) berada dalam satu `db.batch()`. Tenant bukan
// Data_Per_Tenant, jadi tidak difilter pilihan Tenant actor.
import { asc, eq, sql } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import type { TenantNameBody } from "../../shared/schemas/tenant";
import type { Actor, TenantView } from "../../shared/types";
import { type Db, schema } from "../db/client";
import { isUniqueConstraintError } from "../db/errors";
import type { Tenant } from "../db/schema";
import { AppError } from "../errors";
import { canManageTenants } from "../policy";
import { auditStatement, guardedAuditStatement } from "./audit";
import type { ServiceCtx } from "./context";

const { tenants, tenantMembers } = schema;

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
