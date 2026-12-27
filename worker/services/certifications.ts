// Service training dan sertifikasi.
//
// Aturan:
// - Sertifikasi melekat ke orang, tanpa Tenant (Req 8.1). Sertifikasi terlihat
//   jika pemiliknya terlihat dari Pilihan_Tenant (`inVisibleCertOwners`, Req 8.2):
//   personnel aktif dengan keanggotaan aktif di Tenant terpilih, atau personnel
//   nonaktif dengan Keanggotaan_Terakhir di Tenant terpilih. Sertifikasi yang
//   tidak terlihat dibalas 404 (Req 8.4).
// - Staff mencatat untuk dirinya sendiri. Actor yang mengelola data di minimal
//   satu Tenant terpilih (manager, Admin_Tenant, admin) wajib memilih personnel
//   aktif yang terlihat.
// - Ubah dan hapus lewat `canEditCertification` dengan peran actor di Tenant
//   tempat pemilik terlihat.
// - Produk baru wajib produk aktif dari Tenant terpilih tempat pemilik Anggota
//   aktif (Req 8.5). Produk lama boleh dipertahankan (Req 8.6).
// - Status yang diizinkan bergantung pada tipe. Aturan tipe, expiry, dan status
//   dicek lewat schema zod bersama, termasuk saat update (terhadap data lengkap).
// - Status selesai (`done`, `pass`, `failed`) tidak boleh punya tanggal di masa
//   depan. Dicek di sini dengan `ctx.now`, bukan di zod.
// - Penulisan dan audit ditulis dalam satu `db.batch()`. Audit tanpa Tenant (MT-8).
import {
  and,
  asc,
  desc,
  eq,
  gt,
  gte,
  lt,
  lte,
  type SQL,
  sql,
} from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import type { ZodError } from "zod";
import { addDays, todayJakarta } from "../../shared/dates";
import { EXPIRY_WARN_DAYS, expiryStatus } from "../../shared/expiry";
import {
  CERTIFICATION_LIST_LIMIT,
  type CertificationCreateInput,
  type CertificationListQuery,
  type CertificationUpdateInput,
  certificationCreateSchema,
  FINISHED_STATUSES,
} from "../../shared/schemas/certification";
import type { CertificationView, TenantRef } from "../../shared/types";
import { type Db, schema } from "../db/client";
import { AppError } from "../errors";
import { canEditCertification, canManageOthers } from "../policy";
import { auditStatement } from "./audit";
import type { ServiceCtx } from "./context";
import {
  inReach,
  inSelectedTenants,
  inVisibleCertOwners,
  roleIn,
  visibleCertOwnerTenants,
} from "./tenant-scope";

const { certifications, personnel, products } = schema;

type Statements = [BatchItem<"sqlite">, ...BatchItem<"sqlite">[]];

const AUDIT_ENTITY = "certification";
const NOT_FOUND = "Sertifikasi tidak ditemukan.";

/** Batas penerbit yang disarankan. */
export const ISSUER_SUGGESTION_LIMIT = 100;

/** personnel_id → Tenant terpilih tempat sertifikasinya terlihat. */
type OwnerTenants = Map<string, string[]>;

function invalid(field: string, message: string): AppError {
  return new AppError("validation", "Input tidak valid", { [field]: message });
}

/** Mengubah error zod menjadi error validasi dengan field pertama per path. */
function invalidFromZod(error: ZodError): AppError {
  const fields: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path.join(".") || "root";
    if (!(key in fields)) {
      fields[key] = issue.message;
    }
  }
  return new AppError("validation", "Input tidak valid", fields);
}

function groupOwnerTenants(
  pairs: { personnelId: string; tenantId: string }[],
): OwnerTenants {
  const grouped: OwnerTenants = new Map();
  for (const { personnelId, tenantId } of pairs) {
    const list = grouped.get(personnelId);
    if (list) {
      if (!list.includes(tenantId)) list.push(tenantId);
    } else {
      grouped.set(personnelId, [tenantId]);
    }
  }
  return grouped;
}

/** Nama Tenant dari Tenant_Akses (Pilihan_Tenant selalu subset-nya), urut nama. */
function tenantRefs(ctx: ServiceCtx, tenantIds: string[]): TenantRef[] {
  return ctx.tenants.access
    .filter((tenant) => tenantIds.includes(tenant.id))
    .map(({ id, name }) => ({ id, name }))
    .sort(
      (a, b) => a.name.localeCompare(b.name, "id") || (a.id < b.id ? -1 : 1),
    );
}

function ownerRoles(ctx: ServiceCtx, tenantIds: string[]) {
  return tenantIds.map((tenantId) => roleIn(ctx, tenantId));
}

/** Tanggal selesai tidak boleh di masa depan (requirements 8.5). */
function assertFinishedNotFuture(
  status: string,
  date: string,
  now: number,
): void {
  const finished = (FINISHED_STATUSES as readonly string[]).includes(status);
  if (finished && date > todayJakarta(now)) {
    throw invalid(
      "date",
      "Tanggal tidak boleh di masa depan untuk status selesai.",
    );
  }
}

/**
 * Satu baris sertifikasi beserta join personnel dan produk. `productName`
 * diberi alias karena query ini dipakai di `db.batch()`: D1 mengembalikan baris
 * batch sebagai objek, sehingga dua kolom bernama `name` akan saling menimpa.
 */
function selectCertifications(db: Db) {
  return db
    .select({
      certification: certifications,
      personnelFullName: personnel.fullName,
      personnelShortName: personnel.shortName,
      productName: sql<string | null>`${products.name}`.as("product_name"),
    })
    .from(certifications)
    .innerJoin(personnel, eq(personnel.id, certifications.personnelId))
    .leftJoin(products, eq(products.id, certifications.productId));
}

type CertificationRow = Awaited<
  ReturnType<typeof selectCertifications>
>[number];

function toView(
  ctx: ServiceCtx,
  row: CertificationRow,
  owners: OwnerTenants,
): CertificationView {
  const cert = row.certification;
  const tenantIds = owners.get(cert.personnelId) ?? [];
  return {
    id: cert.id,
    personnel: {
      id: cert.personnelId,
      full_name: row.personnelFullName,
      short_name: row.personnelShortName,
    },
    issuer: cert.issuer,
    product:
      cert.productId && row.productName !== null
        ? { id: cert.productId, name: row.productName }
        : null,
    name: cert.name,
    kind: cert.kind,
    status: cert.status,
    date: cert.date,
    expiry: cert.expiry,
    expiry_status: expiryStatus(cert.expiry, todayJakarta(ctx.now)),
    can_edit: canEditCertification(
      ctx.actor,
      ownerRoles(ctx, tenantIds),
      ctx.org,
      cert,
    ),
    tenants: tenantRefs(ctx, tenantIds),
    created_at: cert.createdAt,
    updated_at: cert.updatedAt,
  };
}

/**
 * Sertifikasi yang terlihat dan cocok dengan `where`, beserta Tenant
 * pemiliknya. Satu panggilan D1: statement data dan `visibleCertOwnerTenants`
 * di batch yang sama.
 */
async function selectVisible(
  ctx: ServiceCtx,
  where: SQL | undefined,
  options: { order: "date" | "expiry"; limit: number; offset?: number },
): Promise<CertificationView[]> {
  const order =
    options.order === "date"
      ? [desc(certifications.date), asc(certifications.name)]
      : [asc(certifications.expiry), asc(certifications.name)];
  const [rows, pairs] = await ctx.db.batch([
    selectCertifications(ctx.db)
      .where(
        and(
          inVisibleCertOwners(ctx, certifications.personnelId),
          inReach(ctx, certifications.personnelId),
          where,
        ),
      )
      .orderBy(...order, asc(certifications.id))
      .limit(options.limit)
      .offset(options.offset ?? 0),
    visibleCertOwnerTenants(ctx),
  ]);
  const owners = groupOwnerTenants(pairs);
  return rows.map((row) => toView(ctx, row, owners));
}

/** Sertifikasi terlihat by-id. Tidak terlihat atau tidak ada dibalas 404. */
async function loadVisible(ctx: ServiceCtx, id: string) {
  const [rows, pairs] = await ctx.db.batch([
    selectCertifications(ctx.db)
      .where(
        and(
          eq(certifications.id, id),
          inVisibleCertOwners(ctx, certifications.personnelId),
          inReach(ctx, certifications.personnelId),
        ),
      )
      .limit(1),
    visibleCertOwnerTenants(ctx),
  ]);
  const [row] = rows;
  if (!row) {
    throw new AppError("not_found", NOT_FOUND);
  }
  const owners = groupOwnerTenants(pairs);
  return {
    row,
    tenantIds: owners.get(row.certification.personnelId) ?? [],
    view: toView(ctx, row, owners),
  };
}

/**
 * View sesudah penulisan. Pemilik sudah diotorisasi, jadi baris dimuat tanpa
 * filter visibilitas (contoh: Admin_Global tanpa keanggotaan mencatat untuk
 * dirinya sendiri).
 */
async function viewAfterWrite(
  ctx: ServiceCtx,
  id: string,
): Promise<CertificationView> {
  const [rows, pairs] = await ctx.db.batch([
    selectCertifications(ctx.db).where(eq(certifications.id, id)).limit(1),
    visibleCertOwnerTenants(ctx),
  ]);
  const [row] = rows;
  if (!row) {
    throw new AppError("not_found", NOT_FOUND);
  }
  return toView(ctx, row, groupOwnerTenants(pairs));
}

/**
 * Status pemilik dan Tenant terpilih tempat ia terlihat. `productTenantIds`
 * hanya berisi Tenant tempat pemilik Anggota aktif, jadi kosong untuk pemilik
 * nonaktif (Req 8.5, 8.6).
 */
async function loadOwner(ctx: ServiceCtx, personnelId: string) {
  const [rows, pairs] = await ctx.db.batch([
    ctx.db
      .select({ active: personnel.active })
      .from(personnel)
      .where(eq(personnel.id, personnelId))
      .limit(1),
    visibleCertOwnerTenants(ctx),
  ]);
  const active = rows[0]?.active ?? false;
  const tenantIds = groupOwnerTenants(pairs).get(personnelId) ?? [];
  return {
    exists: rows.length > 0,
    active,
    tenantIds,
    productTenantIds: active ? tenantIds : [],
  };
}

/**
 * Produk baru wajib ada di Tenant terpilih, milik Tenant tempat pemilik Anggota
 * aktif, dan aktif. Produk di luar Pilihan_Tenant diperlakukan seperti tidak
 * ada, supaya keberadaannya tidak terungkap.
 */
async function assertProductAllowed(
  ctx: ServiceCtx,
  productId: string,
  productTenantIds: string[],
): Promise<void> {
  const row = await ctx.db.query.products.findFirst({
    where: and(
      eq(products.id, productId),
      inSelectedTenants(ctx, products.tenantId),
    ),
  });
  if (!row) {
    throw invalid("product_id", "Produk tidak ditemukan.");
  }
  if (!productTenantIds.includes(row.tenantId)) {
    throw invalid("product_id", "Produk bukan milik tim pemilik sertifikasi.");
  }
  if (!row.active) {
    throw invalid("product_id", "Produk nonaktif.");
  }
}

/**
 * Filter status expiry dalam SQL. Tanggal dibandingkan sebagai string
 * `YYYY-MM-DD`, dan expiry kosong tidak cocok dengan filter mana pun.
 */
function expiryCondition(
  filter: NonNullable<CertificationListQuery["expiry"]>,
  today: string,
) {
  const soon = addDays(today, EXPIRY_WARN_DAYS);
  switch (filter) {
    case "expired":
      return lt(certifications.expiry, today);
    case "expiring":
      return and(
        gte(certifications.expiry, today),
        lte(certifications.expiry, soon),
      );
    case "valid":
      return gt(certifications.expiry, soon);
  }
}

/** Daftar sertifikasi dengan filter TPS, penerbit, tipe, status, dan status expiry. */
export async function listCertifications(
  ctx: ServiceCtx,
  query: CertificationListQuery,
  limit = CERTIFICATION_LIST_LIMIT,
): Promise<CertificationView[]> {
  const today = todayJakarta(ctx.now);
  return selectVisible(
    ctx,
    and(
      query.q
        ? sql`instr(lower(${certifications.name} || ' ' || coalesce(${certifications.issuer}, '') || ' ' || coalesce(${products.name}, '') || ' ' || ${personnel.fullName} || ' ' || ${personnel.shortName}), lower(${query.q})) > 0`
        : undefined,
      query.tps ? eq(certifications.personnelId, query.tps) : undefined,
      query.issuer ? eq(certifications.issuer, query.issuer) : undefined,
      query.kind ? eq(certifications.kind, query.kind) : undefined,
      query.status ? eq(certifications.status, query.status) : undefined,
      query.expiry ? expiryCondition(query.expiry, today) : undefined,
    ),
    { order: "date", limit, offset: query.offset },
  );
}

/**
 * Sertifikasi yang expiry-nya jatuh di [hari ini, hari ini + withinDays],
 * urut expiry terdekat. Dipakai tool AI `cert_summary`.
 */
export async function listExpiringCertifications(
  ctx: ServiceCtx,
  options: { tpsId?: string; withinDays: number; limit: number },
): Promise<CertificationView[]> {
  const today = todayJakarta(ctx.now);
  const until = addDays(today, options.withinDays);
  return selectVisible(
    ctx,
    and(
      options.tpsId ? eq(certifications.personnelId, options.tpsId) : undefined,
      gte(certifications.expiry, today),
      lte(certifications.expiry, until),
    ),
    { order: "expiry", limit: options.limit },
  );
}

/** Penerbit dari sertifikasi yang terlihat, untuk saran di form (Req 8.7). */
export async function listIssuers(ctx: ServiceCtx): Promise<string[]> {
  const rows = await ctx.db
    .selectDistinct({ issuer: certifications.issuer })
    .from(certifications)
    .where(
      and(
        inVisibleCertOwners(ctx, certifications.personnelId),
        inReach(ctx, certifications.personnelId),
      ),
    )
    .orderBy(asc(certifications.issuer))
    .limit(ISSUER_SUGGESTION_LIMIT);
  return rows.map((row) => row.issuer);
}

/** Actor boleh mencatat untuk orang lain (punya bawahan, atau admin). */
function managesAnySelected(ctx: ServiceCtx): boolean {
  return canManageOthers(ctx.actor, ctx.org);
}

/** Mencatat training atau sertifikasi. */
export async function createCertification(
  ctx: ServiceCtx,
  input: CertificationCreateInput,
): Promise<CertificationView> {
  // Staff: personnel selalu dirinya, apa pun nilai yang dikirim client.
  let personnelId = ctx.actor.personnelId;
  if (managesAnySelected(ctx)) {
    if (!input.personnel_id) {
      throw invalid("personnel_id", "Personnel wajib dipilih.");
    }
    personnelId = input.personnel_id;
  }
  const owner = await loadOwner(ctx, personnelId);
  if (personnelId !== ctx.actor.personnelId) {
    // Pemilik lain wajib personnel aktif yang terlihat dari Pilihan_Tenant.
    if (!owner.active || owner.tenantIds.length === 0) {
      throw invalid("personnel_id", "Personnel tidak ditemukan atau nonaktif.");
    }
    if (
      !canEditCertification(
        ctx.actor,
        ownerRoles(ctx, owner.tenantIds),
        ctx.org,
        {
          personnelId,
        },
      )
    ) {
      throw new AppError(
        "forbidden",
        "Anda tidak dapat mencatat sertifikasi untuk personnel ini.",
      );
    }
  }
  if (input.product_id) {
    await assertProductAllowed(ctx, input.product_id, owner.productTenantIds);
  }
  assertFinishedNotFuture(input.status, input.date, ctx.now);

  const id = crypto.randomUUID();
  const statements: Statements = [
    ctx.db.insert(certifications).values({
      id,
      personnelId,
      issuer: input.issuer,
      productId: input.product_id ?? null,
      name: input.name,
      kind: input.kind,
      status: input.status,
      date: input.date,
      expiry: input.expiry ?? null,
      createdAt: ctx.now,
      updatedAt: ctx.now,
    }),
    auditStatement(ctx, null, AUDIT_ENTITY, id, "create", {
      after: {
        personnel_id: personnelId,
        issuer: input.issuer,
        product_id: input.product_id ?? null,
        name: input.name,
        kind: input.kind,
        status: input.status,
        date: input.date,
        expiry: input.expiry ?? null,
      },
    }),
  ];
  await ctx.db.batch(statements);
  return viewAfterWrite(ctx, id);
}

/**
 * Mengubah training atau sertifikasi. Data gabungan (lama + perubahan) dicek
 * ulang dengan schema create, sehingga kombinasi tipe dan status tetap valid.
 */
export async function updateCertification(
  ctx: ServiceCtx,
  id: string,
  patch: CertificationUpdateInput,
): Promise<CertificationView> {
  const loaded = await loadVisible(ctx, id);
  const current = loaded.row.certification;
  if (
    !canEditCertification(
      ctx.actor,
      ownerRoles(ctx, loaded.tenantIds),
      ctx.org,
      current,
    )
  ) {
    throw new AppError(
      "forbidden",
      "Anda hanya dapat mengubah sertifikasi milik sendiri.",
    );
  }

  const merged = {
    personnel_id: current.personnelId,
    kind: patch.kind ?? current.kind,
    issuer: patch.issuer ?? current.issuer,
    product_id:
      patch.product_id !== undefined ? patch.product_id : current.productId,
    name: patch.name ?? current.name,
    status: patch.status ?? current.status,
    date: patch.date ?? current.date,
    expiry: patch.expiry !== undefined ? patch.expiry : current.expiry,
  };
  const parsed = certificationCreateSchema.safeParse(merged);
  if (!parsed.success) {
    throw invalidFromZod(parsed.error);
  }
  const next = parsed.data;
  // Produk lama boleh dipertahankan walaupun milik Tenant lain (Req 8.6).
  if (next.product_id && next.product_id !== current.productId) {
    const owner = await loadOwner(ctx, current.personnelId);
    await assertProductAllowed(ctx, next.product_id, owner.productTenantIds);
  }
  assertFinishedNotFuture(next.status, next.date, ctx.now);

  const values = {
    kind: next.kind,
    issuer: next.issuer,
    productId: next.product_id ?? null,
    name: next.name,
    status: next.status,
    date: next.date,
    expiry: next.expiry ?? null,
  };
  const before: Record<string, unknown> = {};
  const after: Record<string, unknown> = {};
  const pairs: [string, unknown, unknown][] = [
    ["kind", current.kind, values.kind],
    ["issuer", current.issuer, values.issuer],
    ["product_id", current.productId, values.productId],
    ["name", current.name, values.name],
    ["status", current.status, values.status],
    ["date", current.date, values.date],
    ["expiry", current.expiry, values.expiry],
  ];
  for (const [field, was, now] of pairs) {
    if (was !== now) {
      before[field] = was;
      after[field] = now;
    }
  }
  if (Object.keys(after).length === 0) {
    return loaded.view;
  }

  await ctx.db.batch([
    ctx.db
      .update(certifications)
      .set({ ...values, updatedAt: ctx.now })
      .where(eq(certifications.id, id)),
    auditStatement(ctx, null, AUDIT_ENTITY, id, "update", { before, after }),
  ]);
  return viewAfterWrite(ctx, id);
}

/** Hapus permanen. Snapshot dicatat di audit. */
export async function deleteCertification(
  ctx: ServiceCtx,
  id: string,
): Promise<{ id: string }> {
  const loaded = await loadVisible(ctx, id);
  const current = loaded.row.certification;
  if (
    !canEditCertification(
      ctx.actor,
      ownerRoles(ctx, loaded.tenantIds),
      ctx.org,
      current,
    )
  ) {
    throw new AppError(
      "forbidden",
      "Anda hanya dapat menghapus sertifikasi milik sendiri.",
    );
  }
  await ctx.db.batch([
    ctx.db.delete(certifications).where(eq(certifications.id, id)),
    auditStatement(ctx, null, AUDIT_ENTITY, id, "delete", {
      snapshot: loaded.view,
    }),
  ]);
  return { id };
}
