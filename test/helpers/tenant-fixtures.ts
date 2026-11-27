// Fixture dua Tenant untuk suite anti bocor dan test multi-tenant.
//
// Tenant dibuat lewat insert langsung (rute `/api/tenants` baru ada di
// Tahap_2). Setiap Tenant berisi manager, Admin_Tenant, dua staff, produk,
// project dengan stage, aktivitas dengan evidence, dan sertifikasi. Semua ID
// unik per pemanggilan, sehingga fixture bisa dibuat berulang dalam satu test.
import { env } from "cloudflare:workers";
import { eq, inArray } from "drizzle-orm";
import { FIRST_TENANT_ID } from "../../shared/tenant";
import { getDb, schema } from "../../worker/db/client";
import { createTestActor, type TestActor } from "./create-test-actor";
import { assignProducts, insertProduct } from "./seed-data";

let counter = 0;

function nextSuffix(): string {
  counter += 1;
  return `${counter}_${crypto.randomUUID().slice(0, 8)}`;
}

export type TenantSeed = {
  id?: string;
  name?: string;
  status?: "active" | "archived";
};

/** Tambah Tenant langsung ke D1. Mengembalikan id Tenant. */
export async function insertTenant(seed: TenantSeed = {}): Promise<string> {
  const suffix = nextSuffix();
  const id = seed.id ?? `tnt_test_${suffix}`;
  const now = Date.now();
  const status = seed.status ?? "active";
  await getDb(env)
    .insert(schema.tenants)
    .values({
      id,
      name: seed.name ?? `Tim ${suffix}`,
      status,
      archivedAt: status === "archived" ? now : null,
      createdAt: now,
      updatedAt: now,
    });
  return id;
}

/** Ubah status Tenant langsung di D1. */
export async function setTenantStatus(
  tenantId: string,
  status: "active" | "archived",
): Promise<void> {
  await getDb(env)
    .update(schema.tenants)
    .set({ status, archivedAt: status === "archived" ? Date.now() : null })
    .where(eq(schema.tenants.id, tenantId));
}

export type TenantSide = {
  tenantId: string;
  manager: TestActor;
  /** Admin_Tenant ber-role staff. */
  tenantAdmin: TestActor;
  staff1: TestActor;
  staff2: TestActor;
  productId: string;
  customerId: string;
  /** Project milik `staff1` dengan satu stage. */
  projectId: string;
  stageId: string;
  /** Aktivitas milik `staff1` dengan satu evidence link. */
  activityId: string;
  evidenceId: string;
  /** Sertifikasi milik `staff1`. */
  certificationId: string;
};

/** Isi satu Tenant dengan anggota dan data bisnis. */
export async function buildTenantSide(tenantId: string): Promise<TenantSide> {
  const membership = [{ tenantId }];
  const manager = await createTestActor({
    role: "manager",
    memberships: membership,
  });
  const tenantAdmin = await createTestActor({
    role: "staff",
    memberships: [{ tenantId, isTenantAdmin: true }],
  });
  const staff1 = await createTestActor({
    role: "staff",
    memberships: membership,
  });
  const staff2 = await createTestActor({
    role: "staff",
    memberships: membership,
  });

  const productId = await insertProduct({ tenantId });
  for (const person of [tenantAdmin, staff1, staff2]) {
    await assignProducts(person.actor.personnelId, [productId], tenantId);
  }

  const db = getDb(env);
  const now = Date.now();
  const suffix = nextSuffix();
  const owner = staff1.actor.personnelId;

  const customerId = `cus_tf_${suffix}`;
  const projectId = `prj_tf_${suffix}`;
  const stageId = `stg_tf_${suffix}`;
  const activityId = `act_tf_${suffix}`;
  const evidenceId = `evd_tf_${suffix}`;
  const certificationId = `crt_tf_${suffix}`;

  await db.batch([
    db.insert(schema.customers).values({
      id: customerId,
      name: `Customer ${suffix}`,
      normalizedName: `customer ${suffix}`,
      createdBy: owner,
      createdAt: now,
      updatedAt: now,
    }),
    db.insert(schema.projects).values({
      id: projectId,
      customerId,
      ownerId: owner,
      currentStage: "presentation",
      createdBy: owner,
      createdAt: now,
      updatedAt: now,
      tenantId,
    }),
    db.insert(schema.projectProducts).values({
      projectId,
      productId,
      tenantId,
    }),
    db.insert(schema.projectStages).values({
      id: stageId,
      projectId,
      stage: "presentation",
      date: "2026-05-04",
      createdBy: owner,
      createdAt: now,
      tenantId,
    }),
    db.insert(schema.activities).values({
      id: activityId,
      personnelId: owner,
      typeId: "meeting",
      date: "2026-05-05",
      summary: `Aktivitas ${suffix}`,
      source: "manual",
      createdBy: owner,
      createdAt: now,
      updatedAt: now,
      tenantId,
    }),
    db.insert(schema.evidence).values({
      id: evidenceId,
      activityId,
      kind: "link",
      url: `https://example.com/${suffix}`,
      createdBy: owner,
      createdAt: now,
      tenantId,
    }),
    db.insert(schema.certifications).values({
      id: certificationId,
      personnelId: owner,
      issuer: `Issuer ${suffix}`,
      productId,
      name: `Sertifikasi ${suffix}`,
      kind: "certification",
      status: "pass",
      date: "2026-04-01",
      expiry: null,
      createdAt: now,
      updatedAt: now,
    }),
  ]);

  return {
    tenantId,
    manager,
    tenantAdmin,
    staff1,
    staff2,
    productId,
    customerId,
    projectId,
    stageId,
    activityId,
    evidenceId,
    certificationId,
  };
}

export type TwoTenantFixture = { a: TenantSide; b: TenantSide };

/**
 * Dua Tenant aktif A dan B dengan isi lengkap. Default A = Tenant_Pertama
 * `tnt_tps1` (sudah ada dari migrasi), B = Tenant baru.
 */
export async function buildTwoTenantFixture(
  options: { tenantAId?: string } = {},
): Promise<TwoTenantFixture> {
  const tenantA = options.tenantAId ?? FIRST_TENANT_ID;
  const tenantB = await insertTenant();
  const a = await buildTenantSide(tenantA);
  const b = await buildTenantSide(tenantB);
  return { a, b };
}

/** Snapshot semua baris Data_Per_Tenant dan sertifikasi milik satu sisi fixture. */
export async function snapshotSide(side: TenantSide) {
  const db = getDb(env);
  const people = [side.manager, side.tenantAdmin, side.staff1, side.staff2].map(
    (p) => p.actor.personnelId,
  );
  const [
    projectRows,
    projectProductRows,
    stageRows,
    activityRows,
    evidenceRows,
    productRows,
    assignmentRows,
    certificationRows,
    membershipRows,
  ] = await db.batch([
    db
      .select()
      .from(schema.projects)
      .where(eq(schema.projects.tenantId, side.tenantId)),
    db
      .select()
      .from(schema.projectProducts)
      .where(eq(schema.projectProducts.tenantId, side.tenantId)),
    db
      .select()
      .from(schema.projectStages)
      .where(eq(schema.projectStages.tenantId, side.tenantId)),
    db
      .select()
      .from(schema.activities)
      .where(eq(schema.activities.tenantId, side.tenantId)),
    db
      .select()
      .from(schema.evidence)
      .where(eq(schema.evidence.tenantId, side.tenantId)),
    db
      .select()
      .from(schema.products)
      .where(eq(schema.products.tenantId, side.tenantId)),
    db
      .select()
      .from(schema.personnelProducts)
      .where(eq(schema.personnelProducts.tenantId, side.tenantId)),
    db
      .select()
      .from(schema.certifications)
      .where(inArray(schema.certifications.personnelId, people)),
    db
      .select()
      .from(schema.tenantMembers)
      .where(eq(schema.tenantMembers.tenantId, side.tenantId)),
  ]);
  return {
    projectRows,
    projectProductRows,
    stageRows,
    activityRows,
    evidenceRows,
    productRows,
    assignmentRows,
    certificationRows,
    membershipRows,
  };
}
