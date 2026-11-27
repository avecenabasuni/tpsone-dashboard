// Service training dan sertifikasi.
//
// Aturan:
// - Staff mencatat untuk dirinya sendiri. Manager dan admin wajib memilih personnel aktif.
// - Ubah dan hapus lewat `canEditCertification` (pemilik, manager, admin).
// - Status yang diizinkan bergantung pada tipe. Aturan tipe, expiry, dan status
//   dicek lewat schema zod bersama, termasuk saat update (terhadap data lengkap).
// - Status selesai (`done`, `pass`, `failed`) tidak boleh punya tanggal di masa
//   depan. Dicek di sini dengan `ctx.now`, bukan di zod.
// - Penulisan dan audit ditulis dalam satu `db.batch()`.
import { and, asc, desc, eq, gt, gte, lt, lte } from "drizzle-orm";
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
import { FIRST_TENANT_ID } from "../../shared/tenant";
import type { CertificationView } from "../../shared/types";
import { type Db, schema } from "../db/client";
import { AppError } from "../errors";
import { canEditCertification, canManageTenantRecords } from "../policy";
import { auditStatement } from "./audit";
import type { ServiceCtx } from "./context";
import { roleIn } from "./tenant-scope";

const { certifications, personnel, products } = schema;

/**
 * Sementara (multi-tenant task 5.1): peran actor di Tenant pemilik sertifikasi
 * dianggap peran di TPS 1. Diganti peran dari `visibleCertOwnerTenants` di
 * task 11.
 */
function ownerRolesTemp(ctx: ServiceCtx) {
  return [roleIn(ctx, FIRST_TENANT_ID)];
}

type Statements = [BatchItem<"sqlite">, ...BatchItem<"sqlite">[]];

const AUDIT_ENTITY = "certification";

/** Batas penerbit yang disarankan. */
export const ISSUER_SUGGESTION_LIMIT = 100;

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

async function assertActivePersonnel(db: Db, personnelId: string) {
  const row = await db.query.personnel.findFirst({
    where: eq(personnel.id, personnelId),
  });
  if (!row?.active) {
    throw invalid("personnel_id", "Personnel tidak ditemukan atau nonaktif.");
  }
}

async function assertProductExists(db: Db, productId: string) {
  const row = await db.query.products.findFirst({
    where: eq(products.id, productId),
  });
  if (!row) {
    throw invalid("product_id", "Produk tidak ditemukan.");
  }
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

/** Satu baris sertifikasi beserta join personnel dan produk. */
function selectCertifications(db: Db) {
  return db
    .select({
      certification: certifications,
      personnelFullName: personnel.fullName,
      personnelShortName: personnel.shortName,
      productName: products.name,
    })
    .from(certifications)
    .innerJoin(personnel, eq(personnel.id, certifications.personnelId))
    .leftJoin(products, eq(products.id, certifications.productId));
}

type CertificationRow = Awaited<
  ReturnType<typeof selectCertifications>
>[number];

function toView(ctx: ServiceCtx, row: CertificationRow): CertificationView {
  const cert = row.certification;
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
    can_edit: canEditCertification(ctx.actor, ownerRolesTemp(ctx), cert),
    created_at: cert.createdAt,
    updated_at: cert.updatedAt,
  };
}

async function loadCertificationRow(db: Db, id: string) {
  const row = await db.query.certifications.findFirst({
    where: eq(certifications.id, id),
  });
  if (!row) {
    throw new AppError("not_found", "Sertifikasi tidak ditemukan.");
  }
  return row;
}

async function getCertificationView(
  ctx: ServiceCtx,
  id: string,
): Promise<CertificationView> {
  const [row] = await selectCertifications(ctx.db)
    .where(eq(certifications.id, id))
    .limit(1);
  if (!row) {
    throw new AppError("not_found", "Sertifikasi tidak ditemukan.");
  }
  return toView(ctx, row);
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
): Promise<CertificationView[]> {
  const today = todayJakarta(ctx.now);
  const rows = await selectCertifications(ctx.db)
    .where(
      and(
        query.tps ? eq(certifications.personnelId, query.tps) : undefined,
        query.issuer ? eq(certifications.issuer, query.issuer) : undefined,
        query.kind ? eq(certifications.kind, query.kind) : undefined,
        query.status ? eq(certifications.status, query.status) : undefined,
        query.expiry ? expiryCondition(query.expiry, today) : undefined,
      ),
    )
    .orderBy(desc(certifications.date), asc(certifications.name))
    .limit(CERTIFICATION_LIST_LIMIT);
  return rows.map((row) => toView(ctx, row));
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
  const rows = await selectCertifications(ctx.db)
    .where(
      and(
        options.tpsId
          ? eq(certifications.personnelId, options.tpsId)
          : undefined,
        gte(certifications.expiry, today),
        lte(certifications.expiry, until),
      ),
    )
    .orderBy(asc(certifications.expiry), asc(certifications.name))
    .limit(options.limit);
  return rows.map((row) => toView(ctx, row));
}

/** Penerbit yang sudah pernah dipakai, untuk saran di form. */
export async function listIssuers(ctx: ServiceCtx): Promise<string[]> {
  const rows = await ctx.db
    .selectDistinct({ issuer: certifications.issuer })
    .from(certifications)
    .orderBy(asc(certifications.issuer))
    .limit(ISSUER_SUGGESTION_LIMIT);
  return rows.map((row) => row.issuer);
}

/** Mencatat training atau sertifikasi. */
export async function createCertification(
  ctx: ServiceCtx,
  input: CertificationCreateInput,
): Promise<CertificationView> {
  // Staff: personnel selalu dirinya, apa pun nilai yang dikirim client.
  let personnelId = ctx.actor.personnelId;
  if (canManageTenantRecords(ctx.actor, roleIn(ctx, FIRST_TENANT_ID))) {
    if (!input.personnel_id) {
      throw invalid("personnel_id", "Personnel wajib dipilih.");
    }
    await assertActivePersonnel(ctx.db, input.personnel_id);
    personnelId = input.personnel_id;
  }
  if (input.product_id) {
    await assertProductExists(ctx.db, input.product_id);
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
  return getCertificationView(ctx, id);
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
  const current = await loadCertificationRow(ctx.db, id);
  if (!canEditCertification(ctx.actor, ownerRolesTemp(ctx), current)) {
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
  if (next.product_id) {
    await assertProductExists(ctx.db, next.product_id);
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
    return getCertificationView(ctx, id);
  }

  await ctx.db.batch([
    ctx.db
      .update(certifications)
      .set({ ...values, updatedAt: ctx.now })
      .where(eq(certifications.id, id)),
    auditStatement(ctx, null, AUDIT_ENTITY, id, "update", { before, after }),
  ]);
  return getCertificationView(ctx, id);
}

/** Hapus permanen. Snapshot dicatat di audit. */
export async function deleteCertification(
  ctx: ServiceCtx,
  id: string,
): Promise<{ id: string }> {
  const current = await loadCertificationRow(ctx.db, id);
  if (!canEditCertification(ctx.actor, ownerRolesTemp(ctx), current)) {
    throw new AppError(
      "forbidden",
      "Anda hanya dapat menghapus sertifikasi milik sendiri.",
    );
  }
  const snapshot = await getCertificationView(ctx, id);
  await ctx.db.batch([
    ctx.db.delete(certifications).where(eq(certifications.id, id)),
    auditStatement(ctx, null, AUDIT_ENTITY, id, "delete", { snapshot }),
  ]);
  return { id };
}
